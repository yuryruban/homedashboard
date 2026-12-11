import type { Entry, Result, Workout } from '../contracts'

export type Session = NonNullable<Workout['session']>
export type Timer = NonNullable<Session['timer']>
export type SetResult = Result['sets'][number]

export function startPlanned(workout: Workout): Workout {
  return prepareResults({ ...workout, status: 'active', runningSince: new Date().toISOString() })
}

export const groupedSets = (item: Entry) => item.exercise.sport === 'strength' && item.exercise.loadKind !== 'static'
export const emptyResult = (itemId: string): Result => ({ itemId, state: 'pending', metrics: {}, sets: [], note: '' })
export const resultFor = (workout: Workout, itemId: string) => workout.results.find(row => row.itemId === itemId) ?? emptyResult(itemId)
export const workingWeight = (row: Result, item: Entry) => row.workingWeight === null ? undefined :
  row.workingWeight ?? row.metrics.weight ?? item.plan.weight
export const newSet = (reps: number, weight?: number): SetResult => ({ id: crypto.randomUUID(), state: 'pending', reps, weight })

export function withResult(workout: Workout, result: Result): Workout {
  return { ...workout, results: [...workout.results.filter(row => row.itemId !== result.itemId), result] }
}

export function prepareResults(workout: Workout): Workout {
  const results = [...workout.results]
  let changed = false
  for (const item of workout.items) {
    const index = results.findIndex(row => row.itemId === item.id)
    const row = results[index]
    if (!row) {
      const { sets, ...metrics } = item.plan
      const setsBased = groupedSets(item)
      const next = {
        ...emptyResult(item.id),
        metrics: setsBased ? {} : metrics,
        sets: setsBased ? Array.from({ length: Math.min(sets ?? 0, 100) }, () => newSet(metrics.reps ?? 0, metrics.weight)) : [],
      }
      if (next.sets.length || Object.keys(next.metrics).length) {
        results.push(next)
        changed = true
      }
    } else if (row.sets.some(set => !set.id || !set.state)) {
      results[index] = { ...row, sets: row.sets.map(set => ({
        ...set, id: set.id ?? crypto.randomUUID(), state: set.state ?? row.state,
        weight: set.weight ?? (set.state === undefined && row.state === 'done' ? row.metrics.weight : undefined),
      })) }
      changed = true
    }
  }
  return changed ? { ...workout, results } : workout
}

export function applyPreset(row: Result, count: number, reps: number, weight?: number) {
  let pending = Math.max(0, count - row.sets.filter(set => set.state !== 'pending').length)
  const sets = row.sets.flatMap(set => {
    if (set.state !== 'pending') return [set]
    if (pending === 0) return []
    pending--
    return [{ ...set, reps, weight }]
  })
  return [...sets, ...Array.from({ length: pending }, () => newSet(reps, weight))]
}

export function elapsedAt(value: Workout, now: number) {
  return value.elapsed + (value.runningSince ? Math.max(0, Math.floor((now - Date.parse(value.runningSince)) / 1000)) : 0)
}
export function clockText(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  return minutes + ':' + String(seconds % 60).padStart(2, '0')
}
export function remainingMs(timer: Timer, now: number) {
  return timer.countdown.state === 'paused' ? timer.countdown.remaining : Math.max(0, timer.countdown.end - now)
}
export function newTimer(kind: Timer['kind'], duration: number, now: number, itemId?: string): Timer {
  return { kind, duration, itemId, countdown: { state: 'running', end: now + duration * 1000 } }
}

export function closeRest(value: Workout, now: number): Workout {
  const session = value.session
  const rest = session?.rest
  if (!rest || !session) return value
  const result = value.results.find(row => row.itemId === rest.itemId)
  if (!result) return { ...value, session: { ...session, rest: undefined } }
  const sets = result.sets.map(set => set.id === rest.setId && set.state === 'done'
    ? { ...set, restSeconds: Math.max(0, Math.floor((now - rest.started) / 1000)) } : set)
  return withResult({ ...value, session: { ...session, rest: undefined } }, { ...result, sets })
}

export function legacyTimer(value: Workout, prefs: { restSeconds: number; roundSeconds: number }) {
  if (value.session?.timer || value.status !== 'active') return value
  const key = 'traning.timer.' + value.id
  try {
    const timer = JSON.parse(localStorage.getItem(key) ?? 'null') as { kind: 'rest' | 'round'; end: number } | null
    if (!timer || !['rest', 'round'].includes(timer.kind) || !Number.isFinite(timer.end)) return value
    return { ...value, session: { ...value.session, timer: {
      kind: timer.kind, duration: timer.kind === 'rest' ? prefs.restSeconds : prefs.roundSeconds,
      countdown: { state: 'running' as const, end: timer.end },
    } } }
  } catch { return value }
}
