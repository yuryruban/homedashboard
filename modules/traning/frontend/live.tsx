import { useEffect, useMemo, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Alert, App, Button, Card, Checkbox, Collapse, Flex, Input, Progress, Popconfirm, Statistic, Tag, Typography } from 'antd'
import { useRuntime } from '../../../packages/ui/runtime'
import { history, records, resultMetrics } from '../calculations'
import type { Entry, Exercise, Result, Settings, Workout } from '../contracts'
import { ExerciseDetails, photoUrl } from './catalog'
import { ExerciseDrawer } from './exercise-picker'
import { ReorderActions, replaceEntry, snapshot } from './routine-controls'
import { DataState, Numbers, Sport, Stepper, factor, fieldsFor, key, planSummary, request, root, statusNames, unit, useData, useWrite } from './shared'
import type { Saved } from './calendar'

const draftKey = (id: string) => 'traning.draft.' + id
type Draft = { value: Workout; attempts: string[] }
function readDraft(id: string) {
  try {
    const raw = JSON.parse(localStorage.getItem(draftKey(id)) ?? 'null') as Draft | Workout | null
    if (!raw) return undefined
    const draft = 'value' in raw ? raw : { value: raw, attempts: [] }
    if (draft.value.id === id && Array.isArray(draft.value.items) && Array.isArray(draft.value.results)) return draft
    return undefined
  } catch { return undefined }
}
function elapsedAt(value: Workout, time: number) {
  return value.elapsed + (value.runningSince ? Math.max(0, Math.floor((time - Date.parse(value.runningSince)) / 1000)) : 0)
}
function timerText(seconds: number) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}
function useJournal(initial: Workout, stored?: Draft) {
  const runtime = useRuntime()
  const client = useQueryClient()
  const [value, setValue] = useState(stored?.value ?? initial)
  const [pending, setPending] = useState(!!stored)
  const [syncing, setSyncing] = useState(false)
  const [error, setError] = useState('')
  const [errorStatus, setErrorStatus] = useState<number>()
  const [storageError, setStorageError] = useState(false)
  const [announced, setAnnounced] = useState<string[]>([])
  const [attempt, retry] = useState(0)
  const latest = useRef(value)
  const inFlight = useRef(false)
  const attempts = useRef(stored?.attempts ?? [])

  function persist(next: Workout | undefined) {
    try {
      if (next) localStorage.setItem(draftKey(initial.id), JSON.stringify({ value: next, attempts: attempts.current }))
      else localStorage.removeItem(draftKey(initial.id))
      setStorageError(false)
    } catch { setStorageError(true) }
  }
  function change(next: Workout) {
    latest.current = next
    setValue(next)
    persist(next)
    setPending(true)
    setError('')
    setErrorStatus(undefined)
  }
  function resolveConflict(keepDraft: boolean) {
    void runtime.request<Workout>(root + 'workouts/' + initial.id).then(saved => {
      const next = keepDraft ? { ...latest.current, revision: saved.revision } : saved
      latest.current = next
      setValue(next)
      attempts.current = []
      persist(keepDraft ? next : undefined)
      setPending(keepDraft)
      setError('')
      setErrorStatus(undefined)
    }, error => setError(error.message))
  }
  useEffect(() => {
    const wake = () => { setError(''); retry(value => value + 1) }
    window.addEventListener('online', wake)
    return () => window.removeEventListener('online', wake)
  }, [])
  useEffect(() => {
    if (!error || !navigator.onLine || (errorStatus !== undefined && errorStatus < 500)) return
    const timer = window.setTimeout(() => { setError(''); retry(value => value + 1) }, 5000)
    return () => window.clearTimeout(timer)
  }, [error, errorStatus])
  useEffect(() => {
    if (!pending || inFlight.current || !navigator.onLine || error) return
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
        const latestValue = latest.current
        const next = newer ? { ...latestValue, revision: saved.workout.revision } : saved.workout
        latest.current = next
        const persisted = readDraft(initial.id)
        const sameTab = !persisted || persisted.attempts.includes(writeToken) && JSON.stringify(persisted.value) === JSON.stringify(latestValue)
        attempts.current = []
        if (sameTab) persist(newer ? next : undefined)
        setValue(next)
        setPending(newer)
        if (saved.records.length) setAnnounced(saved.records)
        client.setQueryData([...key, 'workouts/' + initial.id], saved.workout)
        void client.invalidateQueries({ queryKey: [...key, 'workouts'] })
        void client.invalidateQueries({ queryKey: [...key, 'notices'] })
      } catch (error) {
        const status = error instanceof Error && 'status' in error && typeof error.status === 'number' ? error.status : undefined
        if (status === 409) {
          const saved = await runtime.request<Workout>(root + 'workouts/' + initial.id).catch(() => undefined)
          if (saved?.writeToken && attempts.current.includes(saved.writeToken)) {
            const next = { ...latest.current, revision: saved.revision }
            latest.current = next
            attempts.current = []
            persist(next)
            setValue(next)
            return
          }
        }
        setError((error as Error).message)
        setErrorStatus(status)
      }
      finally {
        inFlight.current = false
        setSyncing(false)
      }
    }, 500)
    return () => window.clearTimeout(timer)
  }, [value, pending, attempt, syncing, error, initial.id, runtime, client])
  return { value, change, pending, syncing, error, errorStatus, storageError, announced, resolveConflict,
    retry: () => { setError(''); retry(value => value + 1) } }
}

type Timer = { kind: 'rest' | 'round'; end: number }
function readTimer(id: string): Timer | undefined {
  try {
    const value = JSON.parse(localStorage.getItem('traning.timer.' + id) ?? 'null') as Timer | null
    return value && ['rest', 'round'].includes(value.kind) && Number.isFinite(value.end) ? value : undefined
  } catch { return undefined }
}
function chime() {
  try {
    const audio = new AudioContext()
    const oscillator = audio.createOscillator()
    const level = audio.createGain()
    level.gain.value = 0.12
    oscillator.frequency.value = 660
    oscillator.connect(level).connect(audio.destination)
    oscillator.start()
    oscillator.stop(audio.currentTime + 0.18)
    oscillator.onended = () => { void audio.close() }
  } catch { /* sound availability depends on the browser */ }
}

export function LiveWorkout({ id, prefs, onClose, incoming, onIncoming }: {
  id: string; prefs: Settings; onClose: () => void; incoming?: Exercise; onIncoming?: () => void
}) {
  const current = useData<Workout>('workouts/' + id)
  const stored = readDraft(id)
  if (!current.data && !stored) return <><Button onClick={onClose}>К календарю</Button><DataState query={current} /></>
  return <Journal key={id} initial={current.data ?? stored!.value} stored={stored} prefs={prefs} onClose={onClose} incoming={incoming} onIncoming={onIncoming} />
}

function Journal({ initial, stored, prefs, onClose, incoming, onIncoming }: {
  initial: Workout; stored?: Draft; prefs: Settings; onClose: () => void; incoming?: Exercise; onIncoming?: () => void
}) {
  const state = useJournal(initial, stored)
  const { value, change } = state
  const acceptedIncoming = useRef<string | undefined>(undefined)
  useEffect(() => {
    if (!incoming || acceptedIncoming.current === incoming.id) return
    acceptedIncoming.current = incoming.id
    if (value.status === 'active') change({ ...value, items: [...value.items, snapshot(incoming, prefs)] })
    onIncoming?.()
  }, [incoming, value, change, prefs, onIncoming])
  const { notification, message } = App.useApp()
  const previous = useData<Workout[]>('workouts')
  const saveTemplate = useWrite('templates')
  const [clock, setClock] = useState(Date.now)
  const [timer, setTimer] = useState(() => readTimer(initial.id))
  const [detail, setDetail] = useState<Exercise>()
  const [editing, setEditing] = useState(false)
  const [picker, setPicker] = useState<Entry | 'add'>()
  const [templateName, setTemplateName] = useState('')
  const editable = value.status === 'active' || editing
  const past = useMemo(() => history((previous.data ?? []).filter(row =>
    row.id !== value.id && Date.parse(row.startsAt) <= Date.parse(value.startsAt))), [previous.data, value.id, value.startsAt])
  const complete = value.results.filter(item => item.state === 'done').length
  const skipped = value.results.filter(item => item.state === 'skipped').length
  const progress = value.items.length ? Math.round((complete + skipped) * 100 / value.items.length) : 0
  const elapsed = elapsedAt(value, clock)
  const remaining = timer ? Math.max(0, Math.ceil((timer.end - clock) / 1000)) : 0
  const clearTimer = () => {
    setTimer(undefined)
    try { localStorage.removeItem('traning.timer.' + initial.id) } catch { /* timer stays in memory */ }
  }
  useEffect(() => {
    const handle = setInterval(() => setClock(Date.now()), 500)
    return () => clearInterval(handle)
  }, [])
  useEffect(() => {
    if (!timer || remaining) return
    setTimer(undefined)
    try { localStorage.removeItem('traning.timer.' + initial.id) } catch { /* timer stays in memory */ }
    if (prefs.notices[timer.kind]) {
      notification.info({ title: timer.kind === 'rest' ? 'Отдых окончен' : 'Раунд окончен' })
      if (prefs.timerSound) chime()
    }
  }, [remaining, timer, notification, prefs.notices, prefs.timerSound, initial.id])
  const recordList = useMemo(() => state.announced.length ? state.announced :
    value.status === 'completed' ? records(value, previous.data ?? []) : [], [state.announced, value, previous.data])
  const startTimer = (kind: Timer['kind'], seconds: number) => {
    const next = { kind, end: Date.now() + seconds * 1000 }
    setClock(Date.now())
    setTimer(next)
    try { localStorage.setItem('traning.timer.' + initial.id, JSON.stringify(next)) } catch { /* timer stays in memory */ }
  }
  function resultFor(item: Entry): Result {
    return value.results.find(result => result.itemId === item.id) ?? { itemId: item.id, metrics: {}, state: 'pending', sets: [], note: '' }
  }
  function update(result: Result) {
    change({ ...value, results: [...value.results.filter(item => item.itemId !== result.itemId), result] })
  }
  function entries(items: Entry[]) {
    const ids = new Set(items.map(item => item.id))
    change({ ...value, items, results: value.results.filter(result => ids.has(result.itemId)) })
  }
  function finish() {
    clearTimer()
    change({ ...value, status: 'completed', runningSince: undefined, finishedAt: new Date().toISOString(),
      elapsed: elapsedAt(value, Date.now()) })
    setEditing(false)
  }
  function template() {
    if (!templateName.trim()) return
    saveTemplate.mutate({ id: crypto.randomUUID(), name: templateName, sport: value.sport, description: value.description,
      note: value.note, minutes: value.minutes, archived: false, items: value.items.map(item => {
        const result = resultFor(item)
        return { ...item, id: crypto.randomUUID(), plan: result.state === 'done' ?
          { ...item.plan, ...result.metrics, ...(result.sets.length ? { sets: result.sets.length, reps: result.sets[0].reps } : {}) } : item.plan }
      }) }, { onSuccess: () => { void message.success('Шаблон сохранён'); setTemplateName('') } })
  }
  return <div className="traning-live">
    <Flex gap={8} wrap align="center"><Button onClick={onClose}>К календарю</Button><Sport value={value.sport} /><Tag>{statusNames[value.status]}</Tag></Flex>
    <Typography.Title level={2} style={{ margin: 0 }}>{value.name}</Typography.Title>
    {value.description && <Typography.Paragraph>{value.description}</Typography.Paragraph>}
    {value.status === 'planned' && <Button type="primary" onClick={() => change({
      ...value, status: 'active', runningSince: new Date().toISOString(),
    })}>Начать</Button>}
    {state.error && <Alert type="error" showIcon title="Черновик ожидает синхронизации" description={state.error}
      action={<Flex gap={4} wrap><Button onClick={state.retry}>Повторить</Button>
        {state.errorStatus === 409 && <>
          <Popconfirm title="Заменить локальный черновик серверной версией?" onConfirm={() => state.resolveConflict(false)}>
            <Button disabled={state.syncing}>Версия сервера</Button>
          </Popconfirm>
          <Popconfirm title="Заменить серверную версию локальным черновиком?" onConfirm={() => state.resolveConflict(true)}>
            <Button disabled={state.syncing}>Мой черновик</Button>
          </Popconfirm>
        </>}
      </Flex>} />}
    {state.storageError && <Alert type="warning" title="Браузер не записал локальный черновик. Дождитесь синхронизации перед закрытием." />}
    {value.status === 'completed' && <Card size="small" title="Итоги тренировки">
      <Flex wrap gap={20}>
        <Statistic title="Выполнено" value={complete} suffix={'/ ' + value.items.length} />
        <Statistic title="Время" value={timerText(elapsed)} />
        {value.intensity && <Statistic title="Нагрузка" value={value.intensity} suffix="/ 10" />}
      </Flex>
      {!!recordList.length && <Typography.Paragraph>Рекорды · {recordList.join(', ')}</Typography.Paragraph>}
      <Flex gap={8} wrap>
        <Button onClick={() => setEditing(!editing)}>{editing ? 'Готово' : 'Изменить результаты'}</Button>
        <Input placeholder="Название нового шаблона" aria-label="Название нового шаблона" style={{ maxWidth: 240 }}
          value={templateName} maxLength={160} onChange={event => setTemplateName(event.target.value)} />
        <Button loading={saveTemplate.isPending} disabled={!templateName.trim()} onClick={template}>Сохранить как шаблон</Button>
      </Flex>
    </Card>}
    {value.status === 'missed' && <Button onClick={() => { setEditing(true); change({
      ...value, status: 'completed', finishedAt: value.endsAt, elapsed: value.minutes * 60,
    }) }}>Записать проведённую тренировку</Button>}
    {value.items.map(item => {
      const row = resultFor(item)
      const earlier = past.filter(value => value.item.exercise.id === item.exercise.id)
      const last = earlier[0]?.result
      const averages = earlier.filter(value => Date.parse(value.workout.startsAt) >= Date.parse(initial.startsAt) - prefs.averageDays * 86_400_000)
      const average = (metric: 'weight' | 'distance' | 'rounds' | 'reps' | 'seconds') => {
        const relevant = averages.map(row => row.values[metric]).filter(value => value > 0)
        return relevant.length ? Number((relevant.reduce((sum, value) => sum + value, 0) / relevant.length).toFixed(1)) : undefined
      }
      const best = (metric: 'weight' | 'distance' | 'rounds' | 'reps') => earlier.reduce((best, value) => Math.max(best, value.values[metric]), 0) || undefined
      const metrics = fieldsFor(item.exercise, true)
      const first = item.exercise.sport === 'strength' ? (earlier.some(row => row.values.weight) ? 'weight' : 'reps') :
        item.exercise.sport === 'run' ? 'distance' : item.exercise.sport === 'boxing' ? 'rounds' : 'reps'
      const ratio = factor('weight', prefs)
      const changeWeight = (weight: number | undefined) => update({ ...row, metrics: { ...row.metrics, weight: weight === undefined ? undefined : weight / ratio } })
      const content = <Flex vertical gap={10}>
        <Typography.Text type="secondary">План · {planSummary(item.plan, prefs) || 'без заданных показателей'}</Typography.Text>
        {item.note && <Typography.Text>{item.note}</Typography.Text>}
        {last && <Typography.Text>{['Прошлый результат', planSummary(last.metrics, prefs),
          last.sets.length ? last.sets.map(set => set.reps + (set.weight === undefined ? '' : ' × ' + Number((set.weight * ratio).toFixed(2)))).join(', ') + ' повт.' : '',
        ].filter(Boolean).join(' · ')}</Typography.Text>}
        {!!averages.length && <Typography.Text type="secondary">Среднее за {prefs.averageDays} дн. · {planSummary({ [first]: average(first) }, prefs) || '—'}</Typography.Text>}
        {!!best(first) && <Typography.Text type="secondary">Рекорд · {planSummary({ [first]: best(first) }, prefs)}</Typography.Text>}
        {editable ? <>
          <Flex gap={8} wrap>
            <Checkbox checked={row.state === 'done'} onChange={event => update({ ...row, state: event.target.checked ? 'done' : 'pending' })}>Выполнено</Checkbox>
            <Button size="small" onClick={() => update({ ...row, state: row.state === 'skipped' ? 'pending' : 'skipped' })}>{row.state === 'skipped' ? 'Вернуть' : 'Пропустить'}</Button>
            {last && <Button size="small" onClick={() => update({ ...last, itemId: item.id, state: row.state })}>Как в прошлый раз</Button>}
          </Flex>
          {item.exercise.sport === 'strength' && item.exercise.loadKind !== 'static' && <>
            {(item.exercise.loadKind !== 'bodyweight' || item.exercise.metrics.includes('weight')) &&
              <Stepper name="Рабочий вес" suffix={unit('weight', prefs)} step={2.5} value={row.metrics.weight === undefined ? undefined : Math.round(row.metrics.weight * ratio * 100) / 100} onChange={changeWeight} />}
            <Flex gap={6} wrap>{prefs.quick.map(({ sets, reps }, index) => <Button key={index} size="large"
              onClick={() => update({ ...row, sets: Array.from({ length: sets }, () => ({ reps })) })}>{sets} × {reps}</Button>)}</Flex>
            {row.sets.map((set, position) => {
              const changeSet = (next: typeof set) => update({ ...row, sets: row.sets.map((set, index) => index === position ? next : set) })
              return <Card size="small" key={position} title={'Подход ' + (position + 1)}
                extra={<Button size="small" onClick={() => update({ ...row, sets: row.sets.filter((_, index) => position !== index) })}>Убрать</Button>}>
                <Flex gap={8} wrap>
                  <Stepper name="Повторения" step={1} integer value={set.reps} onChange={reps => changeSet({ ...set, reps: reps ?? 0 })} />
                  <Stepper name="Свой вес" suffix={unit('weight', prefs)} step={2.5} value={set.weight === undefined ? undefined : Math.round(set.weight * ratio * 100) / 100}
                    onChange={weight => changeSet({ ...set, weight: weight === undefined ? undefined : weight / ratio })} />
                </Flex>
              </Card>
            })}
            <Button onClick={() => update({ ...row, sets: [...row.sets, { reps: item.plan.reps ?? 0 }] })}>Добавить подход</Button>
          </>}
          <Numbers fields={item.exercise.sport === 'strength' ? metrics.filter(metric => metric !== 'weight') : metrics}
            value={row.metrics} onChange={metrics => update({ ...row, metrics })} prefs={prefs} large />
          <Input.TextArea placeholder="Комментарий к результату" aria-label="Комментарий к результату" maxLength={5000}
            value={row.note} onChange={event => update({ ...row, note: event.target.value })} />
          <Flex gap={8} wrap>
            <Button onClick={() => startTimer('rest', row.metrics.restSeconds ?? item.plan.restSeconds ?? prefs.restSeconds)}>Таймер отдыха</Button>
            {item.exercise.metrics.includes('rounds') && <Button onClick={() =>
              startTimer('round', row.metrics.roundSeconds ?? item.plan.roundSeconds ?? prefs.roundSeconds)}>Таймер раунда</Button>}
            <Button onClick={() => setPicker(item)}>Заменить упражнение</Button>
            <Popconfirm title="Убрать упражнение и его результаты?" onConfirm={() => entries(value.items.filter(current => current.id !== item.id))}>
              <Button danger>Убрать упражнение</Button>
            </Popconfirm>
          </Flex>
        </> : <>
          <Typography.Text>{row.state === 'done' ? 'Выполнено' : row.state === 'skipped' ? 'Пропущено' : 'Ожидает результата'} · {planSummary(row.metrics, prefs)}</Typography.Text>
          {!!row.sets.length && <Typography.Text>{row.sets.length} подх. · {resultMetrics(row).reps} повт.</Typography.Text>}
          {!!row.note && <Typography.Text>{row.note}</Typography.Text>}
        </>}
      </Flex>
      return <div key={item.id} data-traning-drop={item.id} data-traning-scope={value.id}>
        <Card size="small" title={<Flex align="center" gap={6}>
          {item.exercise.image && photoUrl(item.exercise.image) && <img src={photoUrl(item.exercise.image)} alt="" className="traning-thumb" />}
          <Button type="link" onClick={() => setDetail(item.exercise)} style={{ whiteSpace: 'normal', height: 'auto', textAlign: 'start' }}>{item.exercise.name}</Button>
        </Flex>} extra={editable && <ReorderActions entries={value.items} item={item} scope={value.id} change={entries} />}>
          {row.state === 'done' ? <Collapse defaultActiveKey={[]} items={[{ key: 'result', label: 'Выполнено · Результат', children: content }]} /> : content}
        </Card>
      </div>
    })}
    {editable && <>
      <Button onClick={() => setPicker('add')}>Добавить упражнения</Button>
      <Card size="small">
        <Flex vertical gap={8}>
          <Numbers fields={['intensity']} value={{ intensity: value.intensity }} onChange={next => change({ ...value, intensity: next.intensity })} prefs={prefs} />
          <Input.TextArea placeholder="Самочувствие" aria-label="Самочувствие" maxLength={5000} value={value.feeling}
            onChange={event => change({ ...value, feeling: event.target.value })} />
          <Input.TextArea placeholder="Комментарии к тренировке" aria-label="Комментарии к тренировке" maxLength={5000}
            value={value.note} onChange={event => change({ ...value, note: event.target.value })} />
        </Flex>
      </Card>
    </>}
    <Card size="small" className="traning-toolbar">
      <Flex vertical gap={4}>
        <Progress percent={progress} size="small" />
        <Flex gap={7} wrap align="center">
          <Typography.Text strong>{complete}/{value.items.length} · {timerText(elapsed)}</Typography.Text>
          <Typography.Text type="secondary" role="status">{state.syncing ? 'Синхронизация…' : state.pending ? 'Черновик на устройстве' : 'Сохранено'}</Typography.Text>
          {timer && <Button size="small" onClick={clearTimer}>{timer.kind === 'rest' ? 'Отдых' : 'Раунд'} {timerText(remaining)} · сбросить</Button>}
          {value.status === 'active' && <>
            {!timer && <Button size="small" onClick={() => startTimer('rest', prefs.restSeconds)}>Отдых</Button>}
            {!timer && value.sport === 'boxing' && <Button size="small" onClick={() => startTimer('round', prefs.roundSeconds)}>Раунд</Button>}
            <Button size="small" onClick={() => change({ ...value, elapsed: elapsedAt(value, Date.now()),
              runningSince: value.runningSince ? undefined : new Date().toISOString() })}>{value.runningSince ? 'Пауза' : 'Продолжить'}</Button>
            <Popconfirm title="Завершить тренировку?" onConfirm={finish}><Button type="primary">Завершить</Button></Popconfirm>
          </>}
        </Flex>
      </Flex>
    </Card>
    <ExerciseDrawer open={!!picker} onClose={() => setPicker(undefined)} sport={value.sport} items={value.items} prefs={prefs}
      replace={picker === 'add' ? undefined : picker} onAdd={exercises => {
        if (picker && picker !== 'add' && exercises[0])
          entries(value.items.map(item => item.id === picker.id ? replaceEntry(item, exercises[0], prefs) : item))
        else entries([...value.items, ...exercises.map(exercise => snapshot(exercise, prefs))])
      }} />
    <ExerciseDetails value={detail} close={() => setDetail(undefined)} />
  </div>
}
