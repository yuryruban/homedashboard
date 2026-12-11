import { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowLeftOutlined, BarChartOutlined, EllipsisOutlined, LeftOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons'
import { Alert, App, Button, Card, Checkbox, Flex, Input, Popconfirm, Progress, Statistic, Typography } from 'antd'
import { Link } from 'react-router-dom'
import { history, records } from '../calculations'
import type { Entry, Exercise, Result, Settings, Workout } from '../contracts'
import { ExerciseDetails } from './exercise-details'
import { ExerciseDrawer } from './exercise-picker'
import { TrainingDialog, TrainingMenu } from './layout'
import { reorder, replaceEntry, snapshot } from './routine-controls'
import { DataState, Numbers, planSummary, root, useData, useWrite, WorkoutStatus } from './shared'
import { WorkoutExercise } from './workout-exercise'
import { cacheWorkout, readDraft, readWorkoutCache, useJournal } from './workout-journal'
import { clockText, closeRest, elapsedAt, legacyTimer, newTimer, prepareResults, remainingMs, resultFor, startPlanned, withResult } from './workout-session'
import type { SetResult, Timer } from './workout-session'
import './workout-mode.css'

const exerciseAnchor = (id: string) => 'workout-item-' + id

function readAutoRest() {
  try { return localStorage.getItem('traning.autorest') === 'true' } catch { return false }
}

function useClock() {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const tick = () => setNow(Date.now())
    const interval = window.setInterval(tick, 250)
    document.addEventListener('visibilitychange', tick)
    window.addEventListener('pageshow', tick)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', tick)
      window.removeEventListener('pageshow', tick)
    }
  }, [])
  return now
}

function useTimerSound() {
  const player = useRef<AudioContext>(undefined)
  useEffect(() => () => { if (player.current) void player.current.close().catch(() => {}) }, [])
  return {
    unlock() {
      try {
        player.current ??= new AudioContext()
        if (player.current.state !== 'running') void player.current.resume().catch(() => {})
      } catch { /* Some mobile browsers restrict Web Audio until a user gesture. */ }
    },
    play() {
      const audio = player.current
      if (!audio || audio.state !== 'running') return
      for (let index = 0; index < 3; index++) {
        const start = audio.currentTime + index * 0.24
        const tone = audio.createOscillator()
        const gain = audio.createGain()
        tone.frequency.value = 660
        gain.gain.setValueAtTime(0.12, start)
        gain.gain.exponentialRampToValueAtTime(0.001, start + 0.14)
        tone.connect(gain).connect(audio.destination)
        tone.onended = () => { tone.disconnect(); gain.disconnect() }
        tone.start(start)
        tone.stop(start + 0.15)
      }
    },
  }
}

export function LiveWorkout({ id, prefs, onClose, incoming, onIncoming, confirmFinish }: {
  id: string; prefs: Settings; onClose: () => void; incoming?: Exercise; onIncoming?: () => void; confirmFinish?: boolean
}) {
  const current = useData<Workout>('workouts/' + id)
  const [local] = useState(() => ({ draft: readDraft(id), cached: readWorkoutCache(id) }))
  const initial = current.data ?? local.draft?.draft.value ?? local.cached
  useEffect(() => { if (current.data) cacheWorkout(current.data) }, [current.data])
  return <div className="workout-mode">
    {initial ? <Journal initial={initial} stored={local.draft} prefs={prefs} onClose={onClose}
      incoming={incoming} onIncoming={onIncoming} confirmFinish={confirmFinish} /> :
      <div className="workout-load"><Button onClick={onClose}>К календарю</Button><DataState query={current} /></div>}
  </div>
}

function Journal({ initial, stored, prefs, onClose, incoming, onIncoming, confirmFinish }: {
  initial: Workout; stored?: ReturnType<typeof readDraft>; prefs: Settings; onClose: () => void;
  incoming?: Exercise; onIncoming?: () => void; confirmFinish?: boolean
}) {
  const state = useJournal(initial, stored)
  const { value, change } = state
  const previous = useData<Workout[]>('workouts')
  const { message } = App.useApp()
  const saveTemplate = useWrite('templates')
  const now = useClock()
  const audio = useTimerSound()
  const acceptedIncoming = useRef<string | undefined>(undefined)
  const initialized = useRef(false)
  const [picker, setPicker] = useState<Entry | 'add'>()
  const [detail, setDetail] = useState<Exercise>()
  const [remove, setRemove] = useState<Entry>()
  const [panel, setPanel] = useState<'settings' | 'feedback' | 'finish' | undefined>(confirmFinish ? 'finish' : undefined)
  const [editing, setEditing] = useState(false)
  const [templateName, setTemplateName] = useState('')
  const [ended, setEnded] = useState<{ itemId?: string; label: string }>()
  const [defaultAutoRest, setDefaultAutoRest] = useState(readAutoRest)
  const editable = value.status === 'active' || editing
  const session = value.session
  const timer = value.status === 'active' ? session?.timer : undefined
  const autoRest = session?.autoRest ?? defaultAutoRest
  const sound = session?.sound ?? prefs.timerSound
  const remaining = timer ? Math.ceil(remainingMs(timer, now) / 1000) : 0
  const elapsed = elapsedAt(value, now)
  const completion = new Map(value.results.map(row => [row.itemId, row.state]))
  const complete = value.results.filter(row => row.state === 'done').length
  const processed = value.results.filter(row => row.state === 'done' || row.state === 'skipped').length
  const focusId = session?.focusId !== undefined ? session.focusId :
    editable ? value.items.find(item => !completion.has(item.id) || completion.get(item.id) === 'pending')?.id ?? null : null
  const focusIndex = value.items.findIndex(item => item.id === focusId)
  const past = useMemo(() => history((previous.data ?? []).filter(row =>
    row.id !== value.id && Date.parse(row.startsAt) <= Date.parse(value.startsAt))), [previous.data, value.id, value.startsAt])
  const lastIntervals = useMemo(() => {
    const intervals = new Map<string, number>()
    for (const workout of [...previous.data ?? []].reverse()) {
      if (workout.id === value.id) continue
      const ids = new Map(workout.items.map(item => [item.id, item.exercise.id]))
      for (const result of workout.results) {
        const id = ids.get(result.itemId)
        if (id && result.metrics.restSeconds !== undefined && result.metrics.restSeconds > 0) intervals.set(id, result.metrics.restSeconds)
      }
    }
    return intervals
  }, [previous.data, value.id])
  const recordList = useMemo(() => state.announced.length ? state.announced :
    value.status === 'completed' ? records(value, previous.data ?? []) : [], [state.announced, value, previous.data])
  const saveStatus = state.error && (state.online || state.errorStatus === 409) ? 'Ошибка синхронизации' :
    !state.online && state.pending && !state.storageError ? 'Офлайн — сохранено на устройстве' :
      state.pending || state.syncing ? 'Сохранение…' : 'Сохранено'

  useEffect(() => {
    if (!initialized.current && editable) {
      initialized.current = true
      change(current => prepareResults(legacyTimer(current, prefs)))
      try { localStorage.removeItem('traning.timer.' + initial.id) } catch { /* Storage may be unavailable. */ }
    }
  }, [editable, change, initial.id, prefs])
  useEffect(() => {
    if (!incoming || acceptedIncoming.current === incoming.id) return
    acceptedIncoming.current = incoming.id
    if (value.status === 'active') {
      const item = snapshot(incoming, prefs)
      change(current => prepareResults({ ...current, items: [...current.items, item], session: { ...current.session, focusId: item.id } }))
    }
    onIncoming?.()
  }, [incoming, value.status, change, prefs, onIncoming])
  const notified = useRef<Timer>(undefined)
  useEffect(() => {
    if (!timer || timer.countdown.state !== 'running' || remaining > 0 || timer === notified.current) return
    notified.current = timer
    change(current => current.session?.timer === timer ? { ...current, session: { ...current.session, timer: undefined } } : current)
    if (prefs.notices[timer.kind])
      setEnded({ itemId: timer.itemId, label: timer.kind === 'rest' ? 'Отдых окончен' : 'Раунд окончен' })
    if (sound && now - timer.countdown.end < 5000) audio.play()
  }, [timer, remaining, now, sound, audio, change, prefs.notices])

  function scrollTo(id: string) {
    requestAnimationFrame(() => document.getElementById(exerciseAnchor(id))?.scrollIntoView({ block: 'start' }))
  }
  function focus(id: string | null, scroll = true) {
    change(current => ({ ...current, session: { ...current.session, focusId: id } }))
    if (id && scroll) scrollTo(id)
  }
  function entryResult(item: Entry, update: (row: Result) => Result) {
    change(current => {
      if (!current.items.some(entry => entry.id === item.id)) return current
      const row = update(resultFor(current, item.id))
      const rest = current.session?.rest
      if (rest?.itemId === item.id && !row.sets.some(set => set.id === rest.setId && set.state === 'done'))
        return withResult({ ...current, session: { ...current.session, rest: undefined, timer: undefined } }, row)
      return withResult(current, row)
    })
  }
  function updateEntries(items: Entry[], selected?: string) {
    const ids = new Set(items.map(item => item.id))
    change(current => {
      const currentSession = current.session
      const staleRest = currentSession?.rest && !ids.has(currentSession.rest.itemId)
      const staleTimer = currentSession?.timer?.itemId && !ids.has(currentSession.timer.itemId)
      const selectedId = selected ?? (focusId && !ids.has(focusId) ? items.find(item => resultFor(current, item.id).state === 'pending')?.id ?? null : focusId)
      return prepareResults({ ...current, items, results: current.results.filter(row => ids.has(row.itemId)),
        session: { ...currentSession, focusId: selectedId, rest: staleRest ? undefined : currentSession?.rest,
          timer: staleTimer ? undefined : currentSession?.timer } })
    })
    if (selected) scrollTo(selected)
  }
  function durationFor(item: Entry) {
    return Math.min(86400, resultFor(value, item.id).metrics.restSeconds || lastIntervals.get(item.exercise.id) ||
      item.plan.restSeconds || item.exercise.restSeconds || prefs.restSeconds)
  }
  function startTimer(item: Entry, seconds: number, kind: Timer['kind'] = 'rest') {
    if (sound) audio.unlock()
    setEnded(undefined)
    change(current => {
      const row = resultFor(current, item.id)
      return withResult({ ...current, session: { ...current.session, timer: newTimer(kind, seconds, Date.now(), item.id) } },
        kind === 'rest' ? { ...row, metrics: { ...row.metrics, restSeconds: seconds } } : row)
    })
  }
  function changeDuration(item: Entry, seconds: number) {
    entryResult(item, row => ({ ...row, metrics: { ...row.metrics, restSeconds: seconds } }))
    if (timer?.kind !== 'rest' || timer.itemId !== item.id) return
    change(current => {
      const active = current.session?.timer
      if (!active) return current
      const moment = Date.now()
      if (!remainingMs(active, moment)) return current
      const rest = Math.max(0, seconds * 1000 - (active.duration * 1000 - remainingMs(active, moment)))
      return { ...current, session: { ...current.session, timer: { ...active, duration: seconds,
        countdown: active.countdown.state === 'paused' && rest > 0 ? { state: 'paused', remaining: rest } :
          { state: 'running', end: moment + rest } } } }
    })
  }
  function pauseTimer() {
    if (sound) audio.unlock()
    change(current => {
      const active = current.session?.timer
      if (!active) return current
      const moment = Date.now()
      if (!remainingMs(active, moment)) return current
      return { ...current, session: { ...current.session, timer: { ...active, countdown: active.countdown.state === 'running'
        ? { state: 'paused', remaining: remainingMs(active, moment) } : { state: 'running', end: moment + active.countdown.remaining } } } }
    })
  }
  function stopRest() {
    change(current => {
      const updated = current.session?.timer?.kind === 'round' ? current : closeRest(current, Date.now())
      return { ...updated, session: { ...updated.session, timer: undefined } }
    })
    setEnded(undefined)
  }
  function toggleSound() {
    if (!sound) audio.unlock()
    change(current => ({ ...current, session: { ...current.session, sound: !sound } }))
  }
  function markSet(item: Entry, set: SetResult, status: NonNullable<SetResult['state']>) {
    if (!set.id) return
    const moment = Date.now()
    if (status === 'done' && sound) audio.unlock()
    if (status === 'done') setEnded(undefined)
    change(current => {
      const running = current.status === 'active'
      const active = status === 'done' && running ? closeRest(current, moment) : current
      const row = resultFor(active, item.id)
      const isOnRest = active.session?.rest?.setId === set.id
      const nextSession = status === 'done' && running ? {
        ...active.session, rest: { itemId: item.id, setId: set.id!, started: moment },
        timer: autoRest ? newTimer('rest', durationFor(item), moment, item.id) : undefined,
      } : isOnRest ? { ...active.session, rest: undefined, timer: undefined } : active.session
      return withResult({ ...active, session: nextSession }, {
        ...row, sets: row.sets.map(currentSet => currentSet.id === set.id ? { ...currentSet, state: status, restSeconds: undefined } : currentSet),
      })
    })
  }
  function markExercise(item: Entry, status: Result['state']) {
    const position = value.items.findIndex(row => row.id === item.id)
    const others = [...value.items.slice(position + 1), ...value.items.slice(0, position)]
    const next = status === 'pending' ? item.id : others.find(row => resultFor(value, row.id).state === 'pending')?.id ?? null
    change(current => withResult({ ...current, session: { ...current.session, focusId: next } },
      { ...resultFor(current, item.id), state: status }))
    if (status !== 'pending' && next) scrollTo(next)
  }
  function finish() {
    change(current => current.status !== 'active' ? current : {
      ...current, status: 'completed', runningSince: undefined, finishedAt: new Date().toISOString(),
      endsAt: current.quickStart ? new Date(Math.max(Date.now(), Date.parse(current.startsAt) + 1)).toISOString() : current.endsAt,
      elapsed: elapsedAt(current, Date.now()), session: { ...current.session, timer: undefined, rest: undefined, focusId: null },
    })
    setPanel(undefined)
    setEditing(false)
    window.scrollTo(0, 0)
  }
  function template() {
    if (!templateName.trim()) return
    saveTemplate.mutate({ id: crypto.randomUUID(), name: templateName, sport: value.sport, description: value.description,
      note: value.note, minutes: value.minutes, archived: false, items: value.items.map(item => {
        const row = resultFor(value, item.id)
        const sets = row.sets.filter(set => set.state === 'done' || set.state === undefined && row.state === 'done')
        const firstSet = sets[0]
        return { ...item, id: crypto.randomUUID(), plan: row.state === 'done' || firstSet
          ? { ...item.plan, ...row.metrics, ...(firstSet ? { sets: sets.length, reps: firstSet.reps, weight: firstSet.weight } : {}) } : item.plan }
      }) }, { onSuccess: () => { void message.success('Шаблон сохранён'); setTemplateName('') } })
  }

  const feedback = <Flex vertical gap={8}>
    <Numbers fields={['intensity']} value={{ intensity: value.intensity }} onChange={next =>
      change(current => ({ ...current, intensity: next.intensity }))} prefs={prefs} />
    <Input.TextArea placeholder="Самочувствие" aria-label="Самочувствие" maxLength={5000} value={value.feeling}
      onChange={event => { const feeling = event.target.value; change(current => ({ ...current, feeling })) }} />
    <Input.TextArea placeholder="Комментарии к тренировке" aria-label="Комментарии к тренировке" maxLength={5000}
      value={value.note} onChange={event => { const note = event.target.value; change(current => ({ ...current, note })) }} />
  </Flex>
  return <div className="traning-live" onPointerDownCapture={sound ? audio.unlock : undefined} onKeyDownCapture={sound ? audio.unlock : undefined}>
    <header className="workout-header">
      <Button icon={<ArrowLeftOutlined />} aria-label="К календарю" onClick={onClose} />
      <div><Typography.Title level={1}>{value.name}</Typography.Title>
        <span>{clockText(elapsed)} · {complete} / {value.items.length} упражнений</span></div>
      <Link className="workout-header-link" to={'/' + root + 'progress'} aria-label="Статистика"><BarChartOutlined /></Link>
      <TrainingMenu label="Действия тренировки" menu={{ items: [
        ...(value.status === 'active' ? [
          { key: 'pause', label: value.runningSince ? 'Пауза тренировки' : 'Продолжить тренировку' },
          { key: 'settings', label: 'Настройки таймера' },
          { key: 'finish', label: 'Завершить тренировку' },
        ] : []),
        { key: 'feedback', label: 'Самочувствие и комментарий', disabled: !editable },
      ], onClick: ({ key }) => {
        if (key === 'pause') change(current => ({ ...current, elapsed: elapsedAt(current, Date.now()),
          runningSince: current.runningSince ? undefined : new Date().toISOString() }))
        if (key === 'settings' || key === 'feedback' || key === 'finish') setPanel(key)
      } }}><Button icon={<EllipsisOutlined />} aria-label="Действия тренировки" /></TrainingMenu>
    </header>
    {state.error && (state.online || state.errorStatus === 409) && <Alert type="error" showIcon title="Ошибка синхронизации" description={state.error}
      action={<Flex gap={4} wrap>
        {state.errorStatus === 409 ? <>
          <Popconfirm title="Заменить черновик серверной версией?" onConfirm={() => state.resolveConflict(false)}>
            <Button disabled={state.syncing}>Версия сервера</Button>
          </Popconfirm>
          <Popconfirm title="Заменить серверную версию черновиком?" onConfirm={() => state.resolveConflict(true)}>
            <Button disabled={state.syncing}>Мой черновик</Button>
          </Popconfirm>
        </> : <Button onClick={state.retry}>Повторить</Button>}
      </Flex>} />}
    {state.storageError && <Alert type="warning" title="Браузер не сохранил локальный черновик" />}
    {!!value.description && <Typography.Paragraph className="workout-description">{value.description}</Typography.Paragraph>}
    {value.status === 'planned' && <Button type="primary" onClick={() => change(startPlanned)}>Начать</Button>}
    {value.status === 'missed' && <Button onClick={() => { setEditing(true); change(current => prepareResults({
      ...current, status: 'completed', finishedAt: current.endsAt, elapsed: current.minutes * 60,
    })) }}>Записать проведённую тренировку</Button>}
    {value.status !== 'active' && <WorkoutStatus row={value} />}
    {value.status === 'completed' && <Card size="small" title="Итоги тренировки">
      <Flex wrap gap={16}>
        <Statistic title="Выполнено" value={complete} suffix={'/ ' + value.items.length} />
        <Statistic title="Время" value={clockText(elapsed)} />
        {value.intensity && <Statistic title="Нагрузка" value={value.intensity} suffix="/ 10" />}
      </Flex>
      {value.feeling && <Typography.Paragraph>{value.feeling}</Typography.Paragraph>}
      {value.note && <Typography.Paragraph>{value.note}</Typography.Paragraph>}
      {!!recordList.length && <Typography.Paragraph>Рекорды · {recordList.join(', ')}</Typography.Paragraph>}
      <Flex gap={8} wrap>
        <Button onClick={() => {
          if (editing) focus(null, false)
          else { change(prepareResults); focus(value.items[0]?.id ?? null, false) }
          setEditing(!editing)
        }}>{editing ? 'Готово' : 'Изменить результаты'}</Button>
        <Input placeholder="Название нового шаблона" aria-label="Название нового шаблона" style={{ maxWidth: 240 }}
          value={templateName} maxLength={160} onChange={event => setTemplateName(event.target.value)} />
        <Button loading={saveTemplate.isPending} disabled={!templateName.trim()} onClick={template}>Сохранить как шаблон</Button>
      </Flex>
    </Card>}
    <div className="workout-exercises">{value.items.map((item, index) => {
      const earlier = past.filter(row => row.item.exercise.id === item.exercise.id)
      const last = earlier[0]?.result
      const recent = earlier.filter(row => Date.parse(row.workout.startsAt) >= Date.parse(initial.startsAt) - prefs.averageDays * 86_400_000)
      const metric = item.exercise.sport === 'strength' ? (earlier.some(row => row.values.weight) ? 'weight' : 'reps') :
        item.exercise.sport === 'run' ? 'distance' : item.exercise.sport === 'boxing' ? 'rounds' : 'reps'
      const measured = recent.map(row => row.values[metric]).filter(value => value > 0)
      const max = earlier.reduce((best, row) => Math.max(best, row.values[metric]), 0)
      const historyInfo = [
        last && (planSummary(last.metrics, prefs) || last.sets.filter(set => set.state !== 'pending' && set.state !== 'skipped').map(set => set.reps).join(', ')),
        measured.length && 'Среднее · ' + planSummary({ [metric]: Number((measured.reduce((sum, value) => sum + value, 0) / measured.length).toFixed(1)) }, prefs),
        max && 'Рекорд · ' + planSummary({ [metric]: max }, prefs),
      ].filter(Boolean).join(' · ')
      return <div key={item.id} id={exerciseAnchor(item.id)} className="workout-exercise-anchor">
        <WorkoutExercise item={item} row={resultFor(value, item.id)} prefs={prefs} scope={value.id} expanded={focusId === item.id}
          active={value.status === 'active'} editable={editable} onToggle={() => focus(focusId === item.id ? null : item.id, false)}
          onDetails={() => setDetail(item.exercise)} update={update => entryResult(item, update)} setState={(set, status) => markSet(item, set, status)}
          exerciseState={status => markExercise(item, status)} previous={last} previousInfo={historyInfo} onReplace={() => setPicker(item)}
          onRemove={() => setRemove(item)} first={index === 0} last={index === value.items.length - 1}
          onMove={step => updateEntries(reorder(value.items, item.id, value.items[index + step].id))}
          onDrop={target => updateEntries(reorder(value.items, item.id, target))}
          rest={{
            timer: timer && (!timer.itemId || timer.itemId === item.id) ? timer : undefined, remaining, duration: durationFor(item),
            resting: session?.rest?.itemId === item.id, ended: ended && (!ended.itemId || ended.itemId === item.id) ? ended.label : undefined,
            start: (seconds, kind) => startTimer(item, seconds, kind), durationChange: seconds => changeDuration(item, seconds),
            pause: pauseTimer, stop: stopRest, sound, toggleSound,
          }} />
      </div>
    })}</div>
    {editable && <Button className="workout-add" icon={<PlusOutlined aria-hidden="true" />} onClick={() => setPicker('add')}>Добавить упражнение</Button>}
    <footer className="workout-footer">
      <div className="workout-save-line">
        <span role="status">{saveStatus}</span>
        {timer?.itemId && timer.itemId !== focusId && <Button onClick={() => focus(timer.itemId!)}>{timer.kind === 'rest' ? 'Отдых' : 'Раунд'} {clockText(remaining)}</Button>}
        {value.status === 'active' && <Button size="small" onClick={() => setPanel('finish')}>Завершить</Button>}
      </div>
      <div className="workout-navigation">
        <Button aria-label="Предыдущее упражнение" disabled={focusIndex <= 0} icon={<LeftOutlined />}
          onClick={() => focus(value.items[focusIndex - 1].id)} />
        <strong>{processed} / {value.items.length}</strong>
        <Progress percent={value.items.length ? Math.round(processed * 100 / value.items.length) : 0} showInfo={false}
          aria-label="Прогресс тренировки" />
        <Button aria-label="Следующее упражнение" disabled={focusIndex >= value.items.length - 1} icon={<RightOutlined />}
          onClick={() => focus(value.items[focusIndex + 1].id)} />
      </div>
    </footer>
    {panel === 'finish' && value.status === 'active' && <TrainingDialog open title="Завершить тренировку?"
      onCancel={() => setPanel(undefined)} onOk={finish} okText="Завершить тренировку" cancelText="Продолжить">
      <Typography.Paragraph type="secondary">По желанию укажите нагрузку, самочувствие и комментарий.</Typography.Paragraph>
      {feedback}
    </TrainingDialog>}
    {panel === 'feedback' && <TrainingDialog open footer={null} title="Самочувствие и комментарий" onCancel={() => setPanel(undefined)}>{feedback}</TrainingDialog>}
    {panel === 'settings' && <TrainingDialog open footer={null} title="Настройки таймера" onCancel={() => setPanel(undefined)}>
      <Flex vertical gap={10}>
        <Checkbox checked={autoRest} onChange={event => {
          const auto = event.target.checked
          setDefaultAutoRest(auto)
          change(current => ({ ...current, session: { ...current.session, autoRest: auto } }))
          try { localStorage.setItem('traning.autorest', String(auto)) } catch { /* The setting remains in the journal. */ }
        }}>Запускать отдых после подхода</Checkbox>
        <Checkbox checked={sound} onChange={toggleSound}>Звуковые сигналы</Checkbox>
      </Flex>
    </TrainingDialog>}
    {remove && <TrainingDialog open title="Убрать упражнение и его результаты?" onCancel={() => setRemove(undefined)}
      okText="Убрать упражнение" okButtonProps={{ danger: true }} onOk={() => {
        updateEntries(value.items.filter(item => item.id !== remove.id))
        setRemove(undefined)
      }} />}
    <ExerciseDrawer open={!!picker} onClose={() => setPicker(undefined)} sport={value.sport} items={value.items} prefs={prefs}
      replace={picker === 'add' ? undefined : picker} onAdd={exercises => {
        if (picker && picker !== 'add' && exercises[0]) {
          const replacement = replaceEntry(picker, exercises[0], prefs)
          updateEntries(value.items.map(item => item.id === picker.id ? replacement : item), replacement.id)
        } else {
          const added = exercises.map(exercise => snapshot(exercise, prefs))
          updateEntries([...value.items, ...added], added[0]?.id)
        }
      }} />
    <ExerciseDetails value={detail} close={() => setDetail(undefined)} />
  </div>
}
