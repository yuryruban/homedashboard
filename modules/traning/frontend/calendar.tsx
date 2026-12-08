import { useEffect, useState } from 'react'
import type { CSSProperties } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Alert, Badge, Button, Card, Flex, Input, InputNumber, List, Modal, Popconfirm, Segmented, Select, Statistic, Tag, Typography, theme } from 'antd'
import { addDays, fromLocal, localDate, startWeek } from '../calculations'
import { workout } from '../contracts'
import type { Exercise, Notice, Settings, Template, Workout } from '../contracts'
import { RoutineFields } from './routine'
import { DragHandle, blankTemplate, snapshot } from './routine-controls'
import { DataState, Empty, Screen, Sport, statusNames, useData, usePrefs, useWrite } from './shared'
import { LiveWorkout } from './live'

export type Saved = { workout: Workout; records: string[] }
const labels = { day: 'День', week: 'Неделя', month: 'Месяц' }
const colors = { planned: 'processing', active: 'warning', completed: 'success', missed: 'error', cancelled: 'default' }
const formatDay = (day: string) => new Intl.DateTimeFormat('ru', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(day))
function toTemplate(value: Workout): Template {
  const { id, name, sport, minutes, items, description, note } = value
  return { id, name, sport, minutes, items, description, note, archived: false }
}

function CalendarEditor({ close, initial, source, exercise, mode, date, prefs, onSaved }: {
  close: () => void; initial?: Workout; source?: Template; exercise?: Exercise; mode: 'planned' | 'completed' | 'active'; date: string; prefs: Settings; onSaved: (id: string) => void
}) {
  const [draft, setDraft] = useState(() => initial ? toTemplate(initial) : source ? {
    ...source, id: crypto.randomUUID(), items: source.items.map(item => ({ ...item, id: crypto.randomUUID() })),
  } : exercise ? { ...blankTemplate(), name: exercise.name, sport: exercise.sport, items: [snapshot(exercise, prefs)] } : blankTemplate())
  const [templateId, setTemplateId] = useState(initial?.templateId ?? source?.id)
  const [start, setStart] = useState(initial ? localDate(initial.startsAt, prefs.timeZone, true) :
    mode === 'active' ? localDate(new Date(), prefs.timeZone, true) : date + 'T18:00')
  const [end, setEnd] = useState(initial ? localDate(initial.endsAt, prefs.timeZone, true) : '')
  const [count, setCount] = useState(1)
  const [every, setEvery] = useState(7)
  const [error, setError] = useState('')
  const templates = useData<Template[]>('templates')
  const save = useWrite<Saved>('workouts')
  const series = useWrite('series', 'POST')
  const applyTemplate = (id: string) => {
    const selected = templates.data?.find(value => value.id === id)
    if (selected) {
      setTemplateId(selected.id)
      setDraft({ ...selected, id: draft.id, items: selected.items.map(item => ({ ...item, id: crypto.randomUUID() })) })
    }
  }
  function submit() {
    try {
      const startsAt = fromLocal(start, prefs.timeZone)
      const endsAt = end ? fromLocal(end, prefs.timeZone) : new Date(Date.parse(startsAt) + draft.minutes * 60_000).toISOString()
      const { archived: _archived, favorite: _favorite, createdAt: _createdAt, pinRank: _pinRank, ...rest } = draft
      const current = new Date().toISOString()
      const value: Workout = {
        ...rest, startsAt, endsAt, status: initial?.status ?? mode, revision: initial?.revision ?? 0,
        templateId, templateUsedAt: initial?.templateUsedAt ?? (templateId ? current : undefined),
        scheduled: initial?.scheduled ?? mode === 'planned',
        results: initial?.results.filter(result => draft.items.some(item => item.id === result.itemId)) ?? [],
        elapsed: initial?.elapsed ?? (mode === 'completed' ? draft.minutes * 60 : 0),
        feeling: initial?.feeling ?? '', intensity: initial?.intensity,
        runningSince: initial ? initial.runningSince : mode === 'active' ? current : undefined,
        finishedAt: initial ? initial.finishedAt : mode === 'completed' ? endsAt : undefined,
      }
      const parsed = workout.safeParse(value)
      if (!parsed.success) throw new Error(parsed.error.issues[0].message)
      if (!initial && mode === 'planned' && count > 1) {
        series.mutate({ base: parsed.data, ids: Array.from({ length: count - 1 }, () => crypto.randomUUID()), everyDays: every }, { onSuccess: close })
      } else save.mutate(parsed.data, { onSuccess: () => { close(); if (value.status !== 'planned') onSaved(value.id) } })
    } catch (error) { setError((error as Error).message) }
  }
  return <Modal open className="traning-modal" title={initial?.revision ? 'Изменить тренировку' : mode === 'completed' ? 'Проведённая тренировка' :
    mode === 'active' ? 'Начать тренировку' : 'Запланировать тренировку'} width={740}
    onCancel={close} onOk={submit} okText="Сохранить" cancelText="Отмена" confirmLoading={save.isPending || series.isPending}>
    {(error || save.error || series.error) && <Alert type="error" title={error || save.error?.message || series.error?.message} />}
    <DataState query={templates} />
    {!initial && <Select aria-label="Создать на основе шаблона" placeholder="На основе шаблона" value={templateId} showSearch optionFilterProp="label" onChange={applyTemplate}
      style={{ width: '100%', marginBlock: 8 }} options={templates.data?.filter(value => !value.archived).map(value => ({ value: value.id, label: value.name }))} />}
    <RoutineFields value={draft} setValue={setDraft} prefs={prefs}>
      <div className="traning-fields" style={{ marginBottom: 12 }}>
        <label>Начало ({prefs.timeZone})<Input type="datetime-local" value={start} onChange={event => setStart(event.target.value)} /></label>
        <label>Окончание (по умолчанию по плану)<Input type="datetime-local" value={end} onChange={event => setEnd(event.target.value)} /></label>
        {!initial && mode === 'planned' && <>
          <label>Число тренировок в серии<InputNumber min={1} precision={0} value={count} onChange={value => setCount(value ?? 1)} /></label>
          {count > 1 && <label>Повтор каждые, дней<InputNumber min={1} max={365} precision={0} value={every} onChange={value => setEvery(value ?? 7)} /></label>}
        </>}
      </div>
    </RoutineFields>
  </Modal>
}

export function CalendarPage() {
  const prefsQuery = usePrefs()
  const { prefs } = prefsQuery
  const list = useData<Workout[]>('workouts')
  const templates = useData<Template[]>('templates')
  const exercises = useData<Exercise[]>('exercises')
  const notices = useData<Notice[]>('notices')
  const allNotices = useData<Notice[]>('notices?all=true')
  const write = useWrite<Saved>('workouts')
  const mark = useWrite('notices')
  const [params, setParams] = useSearchParams()
  const [override, setOverride] = useState<Settings['calendar'] | undefined>(() => {
    try {
      const value = localStorage.getItem('traning.calendar')
      return value === 'day' || value === 'week' || value === 'month' ? value : undefined
    } catch { return undefined }
  })
  const [selected, setSelected] = useState<string>()
  const [editing, setEditing] = useState<{ initial?: Workout; source?: Template; exercise?: Exercise; mode: 'planned' | 'completed' | 'active'; date: string }>()
  const [popup, setPopup] = useState<Workout>()
  const [showNotices, setShowNotices] = useState(false)
  const [error, setError] = useState('')
  const { token } = theme.useToken()
  const today = localDate(new Date(), prefs.timeZone)
  const date = selected ?? today
  const mode = override ?? prefs.calendar
  const calendarAction = params.get('action')
  const templateId = params.get('template')
  const exerciseId = params.get('exercise')
  const incomingId = params.get('addExercise')
  const current = params.get('workout')
  const open = (id: string) => setParams({ workout: id })
  useEffect(() => {
    if (!templateId || !templates.data || !prefsQuery.data) return
    const source = templates.data.find(row => row.id === templateId && !row.archived)
    if (source) setEditing({ source, mode: 'planned', date: today })
    else setError('Шаблон недоступен')
    setParams({}, { replace: true })
  }, [templateId, templates.data, prefsQuery.data, today, setParams])
  useEffect(() => {
    if (!exerciseId || !exercises.data || !prefsQuery.data) return
    const exercise = exercises.data.find(item => item.id === exerciseId && !item.archived)
    if (exercise) setEditing({ exercise, mode: 'planned', date: today })
    else setError('Упражнение недоступно')
    setParams({}, { replace: true })
  }, [exerciseId, exercises.data, prefsQuery.data, today, setParams])
  useEffect(() => {
    if (!calendarAction || !prefsQuery.data) return
    if (calendarAction === 'start-workout' && !list.data) return
    const current = list.data?.find(row => row.status === 'active')
    if (calendarAction === 'start-workout' && current) setParams({ workout: current.id }, { replace: true })
    else {
      if (['start-workout', 'plan-workout', 'log-workout'].includes(calendarAction)) setEditing({
        mode: calendarAction === 'start-workout' ? 'active' : calendarAction === 'log-workout' ? 'completed' : 'planned', date: today,
      })
      setParams({}, { replace: true })
    }
  }, [calendarAction, setParams, today, list.data, prefsQuery.data])
  const all = list.data ?? []
  const active = all.find(row => row.status === 'active')
  const upcoming = all.filter(row => row.status === 'planned' && Date.parse(row.startsAt) >= Date.now()).at(-1)
  const week = startWeek(today, prefs.monday)
  const weekCount = all.filter(row => {
    const day = localDate(row.startsAt, prefs.timeZone)
    return row.status === 'completed' && day >= week && day < addDays(week, 7)
  }).length
  const start = mode === 'month' ? startWeek(date.slice(0, 7) + '-01', prefs.monday) :
    mode === 'week' ? startWeek(date, prefs.monday) : date
  const days = Array.from({ length: mode === 'month' ? 42 : mode === 'week' ? 7 : 1 }, (_, i) => addDays(start, i))
  const calendarDays = new Map<string, Workout[]>()
  for (const row of [...all].reverse()) {
    const day = localDate(row.startsAt, prefs.timeZone)
    const entries = calendarDays.get(day) ?? []
    entries.push(row)
    calendarDays.set(day, entries)
  }
  const byDay = (day: string) => calendarDays.get(day) ?? []
  const navigate = (step: number) => {
    if (mode === 'month') {
      const value = new Date(date.slice(0, 7) + '-01T00:00Z')
      value.setUTCMonth(value.getUTCMonth() + step)
      setSelected(value.toISOString().slice(0, 10))
    } else setSelected(addDays(date, step * (mode === 'week' ? 7 : 1)))
  }
  function move(value: Workout, date: string) {
    try {
      const start = localDate(value.startsAt, prefs.timeZone, true)
      if (start.slice(0, 10) === date) return
      const startsAt = fromLocal(date + start.slice(10), prefs.timeZone)
      const endsAt = new Date(Date.parse(startsAt) + Date.parse(value.endsAt) - Date.parse(value.startsAt)).toISOString()
      setSelected(date)
      write.mutate({ ...value, startsAt, endsAt })
    } catch (error) { setError((error as Error).message) }
  }
  function launch(value: Workout) {
    write.mutate({ ...value, status: 'active', runningSince: new Date().toISOString() },
      { onSuccess: () => { setPopup(undefined); open(value.id) } })
  }
  const status = (row: Workout) => <Tag color={colors[row.status]}>{statusNames[row.status]}</Tag>
  const listDay = byDay(date)
  if (current) return <Screen route="calendar" compact><LiveWorkout id={current} prefs={prefs} onClose={() => setParams({})}
    incoming={incomingId ? exercises.data?.find(item => item.id === incomingId && !item.archived) : undefined}
    onIncoming={() => setParams({ workout: current }, { replace: true })} /></Screen>
  return <Screen route="calendar" actions={<>
    <Button type="primary" onClick={() => setEditing({ mode: 'planned', date })}>Запланировать</Button>
    <Button onClick={() => setEditing({ mode: 'completed', date })}>Добавить проведённую</Button>
    <Badge count={notices.data?.length}><Button onClick={() => setShowNotices(true)}>Напоминания</Button></Badge>
  </>}>
    <DataState query={prefsQuery} /><DataState query={list} />
    {templateId && <DataState query={templates} />}
    {error && <Alert type="error" closable onClose={() => setError('')} title={error} />}
    <div className="traning-grid">
      <Card size="small"><Statistic title="Тренировки за неделю" value={weekCount} suffix={prefs.weeklyGoal ? '/ ' + prefs.weeklyGoal : undefined} /></Card>
      <Card size="small" title="Ближайшая">{upcoming ? <Button className="traning-text-button" type="link" onClick={() => setPopup(upcoming)}>{upcoming.name} · {localDate(upcoming.startsAt, prefs.timeZone, true).replace('T', ' ')}</Button>
        : <Typography.Text type="secondary">План свободен</Typography.Text>}</Card>
      <Card size="small" title={active ? 'Активная тренировка' : 'Начать сейчас'}>
        <Button className="traning-text-button" onClick={() => active ? open(active.id) : setEditing({ mode: 'active', date: today })}>{active?.name ?? 'Новая тренировка'}</Button>
      </Card>
    </div>
    <Card size="small">
      <Flex vertical gap={12}>
        <Flex gap={8} wrap align="center" justify="space-between">
          <Flex gap={6} align="center" wrap>
            <Button aria-label="Предыдущий период" onClick={() => navigate(-1)}>‹</Button>
            <Button onClick={() => setSelected(today)}>Сегодня</Button>
            <Button aria-label="Следующий период" onClick={() => navigate(1)}>›</Button>
            <Typography.Text strong>{mode === 'month' ? date.slice(0, 7) : formatDay(date)}</Typography.Text>
          </Flex>
          <Segmented aria-label="Режим календаря" value={mode} options={Object.entries(labels).map(([value, label]) => ({ value, label }))}
            onChange={value => {
              setOverride(value as Settings['calendar'])
              try { localStorage.setItem('traning.calendar', value) } catch { /* private storage may be blocked */ }
            }} />
        </Flex>
        <div className="traning-days" data-mode={mode} style={{ '--columns': mode === 'day' ? 1 : 7, '--traning-border': token.colorBorderSecondary } as CSSProperties}>
          {days.map(day => {
            const rows = byDay(day)
            return <div key={day} className="traning-day" data-traning-drop={day} data-traning-scope="calendar"
              style={{ background: day === date ? token.colorPrimaryBg : undefined }}>
              <Button type="text" size="small" aria-label={formatDay(day) + ', тренировок ' + rows.length}
                onClick={() => setSelected(day)}>{mode === 'month' ? Number(day.slice(-2)) : formatDay(day)} {rows.length ? '· ' + rows.length : ''}</Button>
              {rows.map(row => <div key={row.id} data-workout data-sport={row.sport}>
                <Button type="link" size="small" onClick={() => setPopup(row)} title={row.name + ' · ' + statusNames[row.status]}>
                  <Badge status={colors[row.status] as 'processing'} />
                  <span className="traning-day-label">{localDate(row.startsAt, prefs.timeZone, true).slice(11)} {row.name}</span>
                </Button>
                {row.status === 'planned' && <DragHandle scope="calendar" label={'Перенести ' + row.name} onDrop={day => move(row, day)} />}
              </div>)}
            </div>
          })}
        </div>
      </Flex>
    </Card>
    {listDay.length ? <Card size="small" title={formatDay(date)}><Flex vertical gap={8}>{listDay.map(row =>
      <Flex key={row.id} gap={6} wrap align="center">
        <Button className="traning-text-button" onClick={() => setPopup(row)}>{localDate(row.startsAt, prefs.timeZone, true).slice(11)} · {row.name}</Button>
        <Sport value={row.sport} />{status(row)}
      </Flex>)}</Flex></Card> : list.data && <Empty text="На выбранный день тренировок нет" />}
    {editing && <CalendarEditor {...editing} prefs={prefs} close={() => setEditing(undefined)} onSaved={open} />}
    {popup && <Modal open title={popup.name} onCancel={() => setPopup(undefined)} footer={null}>
      <Flex vertical gap={10}>
        <Flex wrap><Sport value={popup.sport} />{status(popup)}</Flex>
        <Typography.Text>{localDate(popup.startsAt, prefs.timeZone, true).replace('T', ' ')} — {localDate(popup.endsAt, prefs.timeZone, true).replace('T', ' ')}</Typography.Text>
        <Typography.Text>{popup.items.length} упр. · {popup.minutes} мин</Typography.Text>
        <Typography.Paragraph>{popup.description}</Typography.Paragraph>
        <Flex gap={8} wrap>
          {popup.status === 'planned' && <Button type="primary" loading={write.isPending} onClick={() => launch(popup)}>Начать</Button>}
          {['active', 'completed', 'missed'].includes(popup.status) && <Button type="primary" onClick={() => { open(popup.id); setPopup(undefined) }}>
            {popup.status === 'active' ? 'Продолжить' : popup.status === 'missed' ? 'Внести результаты' : 'Результаты'}
          </Button>}
          <Button onClick={() => { setEditing({ initial: popup, mode: 'planned', date }); setPopup(undefined) }}>Изменить</Button>
          <Button onClick={() => {
            setEditing({ initial: { ...popup, id: crypto.randomUUID(), revision: 0, status: 'planned', templateId: undefined, templateUsedAt: undefined,
              elapsed: 0, results: [], finishedAt: undefined, runningSince: undefined, intensity: undefined, feeling: '',
              items: popup.items.map(item => ({ ...item, id: crypto.randomUUID() })),
            }, mode: 'planned', date }); setPopup(undefined)
          }}>Копировать</Button>
          {['planned', 'active'].includes(popup.status) && <Popconfirm title="Отменить тренировку?" onConfirm={() =>
            write.mutateAsync({ ...popup, status: 'cancelled', runningSince: undefined }).then(() => setPopup(undefined))}><Button danger>Отменить</Button></Popconfirm>}
        </Flex>
      </Flex>
    </Modal>}
    <Modal open={showNotices} title="Напоминания и сводки" onCancel={() => setShowNotices(false)} footer={<Button
      disabled={!notices.data?.length} loading={mark.isPending} onClick={() => mark.mutate({})}>Отметить прочитанными</Button>}>
      <DataState query={allNotices} />
      <List dataSource={allNotices.data ?? []} locale={{ emptyText: 'Напоминаний пока нет' }} renderItem={item =>
        <List.Item><List.Item.Meta title={<Badge status={item.read ? 'default' : 'processing'} text={item.label} />}
          description={localDate(item.createdAt, prefs.timeZone, true).replace('T', ' ')} /></List.Item>} />
    </Modal>
  </Screen>
}
