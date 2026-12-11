import { useEffect, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { useRuntime } from '../../../packages/ui/runtime'
import type { Workout } from '../contracts'
import { key, request, root } from './shared'
import type { Saved } from './calendar'

const prefix = (id: string) => 'traning.draft.' + id
const cacheKey = (id: string) => 'traning.workout-cache.' + id
const tab = (() => {
  try {
    const existing = sessionStorage.getItem('traning.journal-tab')
    if (existing) return existing
    const id = crypto.randomUUID()
    sessionStorage.setItem('traning.journal-tab', id)
    return id
  } catch { return crypto.randomUUID() }
})()
const slot = (id: string) => prefix(id) + '.' + tab
type Draft = { value: Workout; attempts: string[]; updated: number }
type StoredDraft = { address: string; raw: string; draft: Draft }

function parse(address: string, id: string): StoredDraft | undefined {
  const raw = localStorage.getItem(address)
  if (!raw) return
  const data = JSON.parse(raw) as (Partial<Draft> & { value?: Workout }) | Workout
  if (!data || typeof data !== 'object') return
  const envelope = 'value' in data ? data as Partial<Draft> : undefined
  const value = envelope ? envelope.value : data as Workout
  if (value?.id === id && Array.isArray(value.items) && Array.isArray(value.results))
    return { address, raw, draft: { value, attempts: envelope?.attempts ?? [], updated: envelope?.updated ?? 0 } }
}
export function readDraft(id: string) {
  try {
    const own = parse(slot(id), id)
    if (own) return own
    const addresses = Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))
    return addresses.filter((address): address is string => address === prefix(id) || !!address?.startsWith(prefix(id) + '.'))
      .map(address => {
        try { return parse(address, id) } catch { return undefined }
      })
      .filter((row): row is StoredDraft => !!row).sort((a, b) => b.draft.updated - a.draft.updated)[0]
  } catch { return undefined }
}
export function readWorkoutCache(id: string) {
  try { return parse(cacheKey(id), id)?.draft.value } catch { return undefined }
}
export function cacheWorkout(value: Workout) {
  try {
    const previous = readWorkoutCache(value.id)
    if (!previous || previous.revision <= value.revision) localStorage.setItem(cacheKey(value.id), JSON.stringify(value))
  } catch { /* Draft storage errors are handled independently. */ }
}

export function useJournal(initial: Workout, stored?: StoredDraft) {
  const runtime = useRuntime()
  const client = useQueryClient()
  const [value, setValue] = useState(stored?.draft.value ?? initial)
  const [pending, setPending] = useState(!!stored)
  const [syncing, setSyncing] = useState(false)
  const [online, setOnline] = useState(() => navigator.onLine)
  const [error, setError] = useState('')
  const [errorStatus, setErrorStatus] = useState<number>()
  const [storageError, setStorageError] = useState(false)
  const [announced, setAnnounced] = useState<string[]>([])
  const [attempt, retry] = useState(0)
  const latest = useRef(value)
  const inFlight = useRef(false)
  const attempts = useRef(stored?.draft.attempts ?? [])
  const adopted = useRef(stored?.address !== slot(initial.id) ? stored : undefined)
  const written = useRef(stored?.address === slot(initial.id) ? stored.raw : undefined)

  function persist(next: Workout | undefined, checkPrevious = false) {
    try {
      if (checkPrevious && localStorage.getItem(slot(initial.id)) !== (written.current ?? null)) return
      if (next) {
        const raw = JSON.stringify({ value: next, attempts: attempts.current, updated: Date.now() })
        localStorage.setItem(slot(initial.id), raw)
        written.current = raw
      } else if (localStorage.getItem(slot(initial.id)) === written.current) {
        localStorage.removeItem(slot(initial.id))
        written.current = undefined
      }
      setStorageError(false)
    } catch { setStorageError(true) }
  }
  function clearAdopted() {
    const source = adopted.current
    adopted.current = undefined
    try {
      if (source && localStorage.getItem(source.address) === source.raw) localStorage.removeItem(source.address)
    } catch { /* An unchanged draft may be offered again after reopening. */ }
  }
  function change(update: (current: Workout) => Workout) {
    const next = update(latest.current)
    if (next === latest.current) return
    latest.current = next
    persist(next)
    setValue(next)
    setPending(true)
  }
  function retryNow() {
    if (errorStatus === 409) return
    setError('')
    setErrorStatus(undefined)
    retry(value => value + 1)
  }
  function resolveConflict(keepDraft: boolean) {
    if (inFlight.current) return
    inFlight.current = true
    setSyncing(true)
    void runtime.request<Workout>(root + 'workouts/' + initial.id).then(saved => {
      const next = keepDraft ? { ...latest.current, revision: saved.revision } : saved
      latest.current = next
      setValue(next)
      attempts.current = []
      persist(keepDraft ? next : undefined)
      clearAdopted()
      cacheWorkout(saved)
      setPending(keepDraft)
      setError('')
      setErrorStatus(undefined)
    }, error => setError(error.message)).finally(() => {
      inFlight.current = false
      setSyncing(false)
    })
  }
  useEffect(() => {
    const wake = () => { setOnline(true); retry(count => count + 1) }
    const sleep = () => setOnline(false)
    window.addEventListener('online', wake)
    window.addEventListener('offline', sleep)
    return () => { window.removeEventListener('online', wake); window.removeEventListener('offline', sleep) }
  }, [])
  useEffect(() => {
    if (!error || !online || (errorStatus !== undefined && errorStatus !== 429 && errorStatus < 500)) return
    const timer = window.setTimeout(() => { setError(''); retry(count => count + 1) }, 5000)
    return () => window.clearTimeout(timer)
  }, [error, errorStatus, online])
  useEffect(() => {
    if (!pending || inFlight.current || !online || error) return
    const timer = window.setTimeout(async () => {
      const input = latest.current
      const writeToken = crypto.randomUUID()
      attempts.current = [...attempts.current.slice(-15), writeToken]
      persist(input)
      inFlight.current = true
      setSyncing(true)
      try {
        const saved = await request<Saved>(runtime, 'workouts', 'PUT', { ...input, writeToken })
        const newer = latest.current !== input
        // The server trims text. Keep the current input unchanged while the user is editing it.
        const next = { ...latest.current, revision: saved.workout.revision }
        latest.current = next
        attempts.current = []
        persist(newer ? next : undefined, true)
        clearAdopted()
        cacheWorkout(saved.workout)
        setValue(next)
        setPending(newer)
        if (saved.records.length) setAnnounced(saved.records)
        client.setQueryData([...key, 'workouts/' + initial.id], saved.workout)
        void client.invalidateQueries({ queryKey: [...key, 'workouts'] })
        void client.invalidateQueries({ queryKey: [...key, 'notices'] })
        if (saved.workout.quickStart === 'new') void client.invalidateQueries({ queryKey: [...key, 'templates'] })
      } catch (failure) {
        const status = failure instanceof Error && 'status' in failure && typeof failure.status === 'number' ? failure.status : undefined
        if (status === 409) {
          const saved = await runtime.request<Workout>(root + 'workouts/' + initial.id).catch(() => undefined)
          if (saved?.writeToken && attempts.current.includes(saved.writeToken)) {
            const next = { ...latest.current, revision: saved.revision }
            latest.current = next
            attempts.current = []
            persist(next, true)
            setValue(next)
            return
          }
        }
        setError((failure as Error).message)
        setErrorStatus(status)
      } finally {
        inFlight.current = false
        setSyncing(false)
      }
    }, 500)
    return () => window.clearTimeout(timer)
  }, [value, pending, attempt, syncing, online, error, initial.id, runtime, client])
  return { value, change, pending, syncing, online, error, errorStatus, storageError, announced, resolveConflict, retry: retryNow }
}
