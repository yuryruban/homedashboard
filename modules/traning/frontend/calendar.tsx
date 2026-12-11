import { TrainingDialog, TrainingLayout } from './layout'
import { QuickStart } from './quick-start'
import type { StartMode } from './quick-start'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ArrowRightOutlined, BellOutlined, BookOutlined, CalendarOutlined, PlayCircleOutlined,
  PlusOutlined, RightOutlined, ScheduleOutlined, SearchOutlined, ThunderboltFilled } from '@ant-design/icons'
import { Alert, Badge, Button, Card, Flex, Input, InputNumber, List, Popconfirm, Select, Typography } from 'antd'
import { addDays, fromLocal, localDate, startWeek } from '../calculations'
import { workout } from '../contracts'
import type { Exercise, Notice, Settings, Template, Workout } from '../contracts'
import { RoutineFields } from './routine'
import { blankTemplate, snapshot } from './routine-controls'
import { DataState, Sport, WorkoutStatus, useData, usePrefs, useWrite } from './shared'
import { LiveWorkout } from './live'
import { CalendarGrid, WeekSummary, WorkoutCard, readableDay, workoutTime } from './calendar-view'

export type Saved = { workout: Workout; records: string[] }
type EditRequest = { initial?: Workout; source?: Template; exercise?: Exercise; mode: 'planned' | 'completed' | 'active';
  date: string; quick?: 'series'; name?: string }
function toTemplate(value: Workout): Template {
  const { id, name, sport, minutes, items, description, note } = value
  return { id, name, sport, minutes, items, description, note, archived: false }
}

function CalendarEditor({ close, initial, source, exercise, mode, date, quick, name, prefs, onSaved }: EditRequest & {
  close: () => void; prefs: Settings; onSaved: (id: string) => void
}) {
  const [draft, setDraft] = useState(() => initial ? toTemplate(initial) : source ? {
    ...source, id: crypto.randomUUID(), items: source.items.map(item => ({ ...item, id: crypto.randomUUID() })),
  } : exercise ? { ...blankTemplate(), name: exercise.name, sport: exercise.sport, items: [snapshot(exercise, prefs)] } : { ...blankTemplate(), name: name ?? '' })
  const [templateId, setTemplateId] = useState(initial?.templateId ?? source?.id)
  const [start, setStart] = useState(initial ? localDate(initial.startsAt, prefs.timeZone, true) :
    mode === 'active' ? localDate(new Date(), prefs.timeZone, true) : date + 'T18:00')
  const [end, setEnd] = useState(initial ? localDate(initial.endsAt, prefs.timeZone, true) : '')
  const [count, setCount] = useState(quick === 'series' ? 2 : 1)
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
        feeling: initial?.feeling ?? '', intensity: initial?.intensity, session: initial?.session,
        seriesId: initial?.seriesId,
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
  return <TrainingDialog open mobile={false} className="traning-modal quick-start-dialog" title={initial?.revision ? 'Изменить тренировку' : mode === 'completed' ? 'Проведённая тренировка' :
    mode === 'active' ? 'Начать тренировку' : quick === 'series' ? 'Запланировать серию' : 'Запланировать тренировку'} width={740}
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
  </TrainingDialog>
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
  const [editing, setEditing] = useState<EditRequest>()
  const [startMode, setStartMode] = useState<StartMode>()
  const [quickEntry, setQuickEntry] = useState<'planned' | 'completed' | 'series'>()
  const [seriesScope, setSeriesScope] = useState<'future' | 'all'>('future')
  const [seriesAction, setSeriesAction] = useState<'cancel' | 'move' | 'edit'>()
  const [seriesValue, setSeriesValue] = useState('')
  const seriesWrite = useWrite('series/change', 'POST')
  const [popupId, setPopup] = useState<string>()
  const [moveDate, setMoveDate] = useState<string>()
  const [panel, setPanel] = useState<'actions' | 'notices' | 'upcoming' | 'search'>()
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const today = localDate(new Date(), prefs.timeZone)
  const date = selected ?? today
  const mode = override ?? prefs.calendar
  const calendarAction = params.get('action')
  const templateId = params.get('template')
  const exerciseId = params.get('exercise')
  const incomingId = params.get('addExercise')
  const current = params.get('workout')
  const all = list.data ?? []
  const active = all.filter(row => row.status === 'active')
    .sort((first, second) => (second.runningSince ?? '').localeCompare(first.runningSince ?? ''))[0]
  const open = (id: string, finish = false) => setParams({ workout: id, ...(finish ? { action: 'finish-workout' } : {}) })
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
    if (!calendarAction || !prefsQuery.data || current) return
    if (calendarAction === 'start-workout' && !list.data) return
    if (calendarAction === 'start-workout' && active) setParams({ workout: active.id }, { replace: true })
    else {
      if (calendarAction === 'start-workout') setStartMode('new')
      if (['plan-workout', 'log-workout'].includes(calendarAction)) setEditing({
        mode: calendarAction === 'log-workout' ? 'completed' : 'planned', date: today,
      })
      setParams({}, { replace: true })
    }
  }, [calendarAction, current, setParams, today, active, list.data, prefsQuery.data])
  const now = Date.now()
  const upcoming = [...all].reverse().filter(row => row.status === 'planned' && Date.parse(row.startsAt) >= now)
  const popup = all.find(row => row.id === popupId)
  const searchTerm = search.trim().toLowerCase()
  const matches = panel === 'search' && searchTerm ? all.filter(row => row.name.toLowerCase().includes(searchTerm)) : []
  const details = (row: Workout) => {
    setPanel(undefined)
    setMoveDate(undefined)
    setPopup(row.id)
  }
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
    setError('')
    try {
      const start = localDate(value.startsAt, prefs.timeZone, true)
      if (start.slice(0, 10) === date) return
      const startsAt = fromLocal(date + start.slice(10), prefs.timeZone)
      const endsAt = new Date(Date.parse(startsAt) + Date.parse(value.endsAt) - Date.parse(value.startsAt)).toISOString()
      write.mutate({ ...value, startsAt, endsAt }, { onSuccess: () => {
        setSelected(date)
        setPopup(undefined)
      } })
    } catch (error) { setError((error as Error).message) }
  }
  function launch(value: Workout) {
    write.mutate({ ...value, status: 'active', runningSince: new Date().toISOString() },
      { onSuccess: () => { setPopup(undefined); open(value.id) } })
  }
  const listDay = byDay(date).filter(row => row.id !== active?.id)
  if (current) return <LiveWorkout key={current} id={current} prefs={prefs} onClose={() => setParams({})}
    confirmFinish={calendarAction === 'finish-workout'}
    incoming={incomingId ? exercises.data?.find(item => item.id === incomingId && !item.archived) : undefined}
    onIncoming={() => setParams({ workout: current }, { replace: true })} />
  const edit = (request: EditRequest) => { setPanel(undefined); setPopup(undefined); setEditing(request) }
  const actions = [
    { label: 'Новое занятие', Icon: CalendarOutlined, run: () => { setPanel(undefined); setQuickEntry('planned') } },
    { label: active ? 'Продолжить тренировку' : 'Начать тренировку', Icon: PlayCircleOutlined, run: () => {
      if (active) { setPanel(undefined); open(active.id) }
      else { setPanel(undefined); setStartMode('new') }
    } },
    { label: 'По шаблону', Icon: BookOutlined, run: () => { setPanel(undefined); setStartMode('template') } },
    { label: 'Серия занятий', Icon: ScheduleOutlined, run: () => { setPanel(undefined); setQuickEntry('series') } },
    { label: 'Добавить результат', Icon: PlusOutlined, run: () => { setPanel(undefined); setQuickEntry('completed') } },
  ]
  const quickActions = actions.map(({ label, Icon, run }) =>
    <Button key={label} icon={<Icon aria-hidden="true" />} onClick={run}>{label}</Button>)
  const workoutLinks = (rows: Workout[]) => <ul className="training-workout-links">{rows.map(row =>
    <li key={row.id}><Button type="text" aria-label={row.name + ', ' +
      readableDay(localDate(row.startsAt, prefs.timeZone)) + ' ' + workoutTime(row, prefs)}
      onClick={() => details(row)}>
      <i data-status={row.status} aria-hidden="true" />
      <span className="training-workout-link-text"><strong>{row.name}</strong>
        <span>{readableDay(localDate(row.startsAt, prefs.timeZone))} · {workoutTime(row, prefs)}</span></span>
      <RightOutlined />
    </Button></li>)}</ul>
  const primaryFor = (row: Workout) => {
    if (row.status === 'planned') return { primary: () => launch(row), primaryLabel: 'Начать' }
    if (row.status === 'completed') return { primary: () => open(row.id), primaryLabel: 'Результаты' }
    if (row.status === 'missed') return { primary: () => open(row.id), primaryLabel: 'Внести результаты' }
    if (row.status === 'active') return { primary: () => open(row.id), primaryLabel: 'Продолжить тренировку' }
    return {}
  }
  return <TrainingLayout route="calendar" actions={<>
          <Button aria-label="Поиск тренировок" icon={<SearchOutlined />} onClick={() => { setSearch(''); setPanel('search') }} />
          <Badge count={notices.data?.length}><Button aria-label="Напоминания" icon={<BellOutlined />} onClick={() => setPanel('notices')} /></Badge>
        </>} overlays={<>
      {editing && <CalendarEditor {...editing} prefs={prefs} close={() => setEditing(undefined)} onSaved={open} />}
      {(startMode || quickEntry) && <QuickStart initial={startMode ?? 'template'} action={quickEntry} date={date} timeZone={prefs.timeZone}
        workouts={all} close={() => { setStartMode(undefined); setQuickEntry(undefined) }} open={open} />}
      {popup && <TrainingDialog open footer={null} title={popup.name} onCancel={() => setPopup(undefined)}>
        <Flex vertical gap={12} className="training-details">
          <Flex wrap><Sport value={popup.sport} /><WorkoutStatus row={popup} /></Flex>
          <Typography.Text>{localDate(popup.startsAt, prefs.timeZone, true).replace('T', ' ')} — {localDate(popup.endsAt, prefs.timeZone, true).replace('T', ' ')}</Typography.Text>
          <Typography.Text>{popup.items.length} упр. · {popup.minutes} мин</Typography.Text>
          {popup.description && <Typography.Paragraph>{popup.description}</Typography.Paragraph>}
          {moveDate === undefined ? <Flex gap={8} wrap>
            {primaryFor(popup).primary && <Button type="primary" loading={write.isPending} onClick={() => {
              primaryFor(popup).primary?.()
              if (popup.status !== 'planned') setPopup(undefined)
            }}>{primaryFor(popup).primaryLabel}</Button>}
            <Button onClick={() => edit({ initial: popup, mode: 'planned', date })}>Изменить</Button>
            {popup.status === 'planned' && <Button disabled={write.isPending}
              onClick={() => { setError(''); setMoveDate(localDate(popup.startsAt, prefs.timeZone)) }}>Перенести</Button>}
            <Button onClick={() => edit({
              initial: { ...popup, id: crypto.randomUUID(), revision: 0, status: 'planned', templateId: undefined, templateUsedAt: undefined,
                elapsed: 0, results: [], finishedAt: undefined, runningSince: undefined, intensity: undefined, feeling: '', session: undefined, seriesId: undefined,
                items: popup.items.map(item => ({ ...item, id: crypto.randomUUID() })) },
              mode: 'planned', date,
            })}>Копировать</Button>
            {['planned', 'active'].includes(popup.status) && <Popconfirm title="Отменить тренировку?" onConfirm={() =>
              write.mutateAsync({ ...popup, status: 'cancelled', runningSince: undefined }).then(() => setPopup(undefined))}>
              <Button danger disabled={write.isPending}>Отменить</Button></Popconfirm>}
            {popup.seriesId && popup.status === 'planned' && <Button onClick={() => { setSeriesAction('edit'); setSeriesValue(popup.name) }}>Управление серией</Button>}
          </Flex> : <>
            {error && <Alert type="error" title={error} />}
            <label>Новая дата ({prefs.timeZone})<Input type="date" value={moveDate} onChange={event => setMoveDate(event.target.value)} /></label>
            <Flex gap={8} wrap>
              <Button type="primary" loading={write.isPending}
                disabled={!moveDate || moveDate === localDate(popup.startsAt, prefs.timeZone)}
                onClick={() => move(popup, moveDate)}>Сохранить перенос</Button>
              <Button onClick={() => setMoveDate(undefined)}>Назад</Button>
            </Flex>
          </>}
        </Flex>
      </TrainingDialog>}
      {popup && seriesAction && <TrainingDialog open title="Управление серией" onCancel={() => setSeriesAction(undefined)}
        okText="Применить" confirmLoading={seriesWrite.isPending} onOk={() => seriesWrite.mutate({
          anchor: popup.id, scope: seriesScope, action: seriesAction,
          ...(seriesAction === 'move' ? { date: seriesValue } : seriesAction === 'edit' ? { name: seriesValue } : {}),
        }, { onSuccess: () => { setSeriesAction(undefined); setPopup(undefined) } })}>
        <Flex vertical gap={10}>
          <Select aria-label="Действие с серией" value={seriesAction} onChange={value => { setSeriesAction(value); setSeriesValue(value === 'edit' ? popup.name : localDate(popup.startsAt, prefs.timeZone)) }}
            options={[{ value: 'edit', label: 'Изменить название' }, { value: 'move', label: 'Перенести' }, { value: 'cancel', label: 'Отменить занятия' }]} />
          <Select aria-label="Область серии" value={seriesScope} onChange={setSeriesScope}
            options={[{ value: 'future', label: 'Выбранное и будущие' }, { value: 'all', label: 'Вся серия' }]} />
          {seriesAction !== 'cancel' && <Input aria-label={seriesAction === 'edit' ? 'Название серии' : 'Новая дата серии'}
            type={seriesAction === 'move' ? 'date' : 'text'} value={seriesValue} onChange={event => setSeriesValue(event.target.value)} />}
          <Typography.Text type="secondary">Изменяются запланированные занятия. Проведённые тренировки сохраняются.</Typography.Text>
        </Flex>
      </TrainingDialog>}
      {panel === 'actions' && <TrainingDialog open footer={null} title="Быстрые действия" onCancel={() => setPanel(undefined)}>
        <div className="training-quick-sheet">{quickActions}</div>
      </TrainingDialog>}
      {panel === 'upcoming' && <TrainingDialog open footer={null} title="Ближайшие занятия" onCancel={() => setPanel(undefined)}>
        {workoutLinks(upcoming)}
      </TrainingDialog>}
      {panel === 'search' && <TrainingDialog open footer={null} title="Поиск тренировок" onCancel={() => setPanel(undefined)}>
        <Input type="search" aria-label="Название тренировки" placeholder="Название тренировки" value={search}
          onChange={event => setSearch(event.target.value)} />
        {searchTerm && (matches.length ? workoutLinks(matches) : <p>Тренировки не найдены</p>)}
      </TrainingDialog>}
      {panel === 'notices' && <TrainingDialog open footer={null} title="Напоминания и сводки" onCancel={() => setPanel(undefined)}>
        <DataState query={allNotices} />
        <List dataSource={allNotices.data ?? []} locale={{ emptyText: 'Напоминаний пока нет' }} renderItem={item =>
          <List.Item><List.Item.Meta title={<Badge status={item.read ? 'default' : 'processing'} text={item.label} />}
            description={localDate(item.createdAt, prefs.timeZone, true).replace('T', ' ')} /></List.Item>} />
        <Button disabled={!notices.data?.length} loading={mark.isPending}
          onClick={() => mark.mutate({})}>Отметить прочитанными</Button>
      </TrainingDialog>}
  </>}>
    <DataState query={prefsQuery} /><DataState query={list} />
    {templateId && <DataState query={templates} />}
    {error && !(popup && moveDate !== undefined) && <Alert type="error" closable onClose={() => setError('')} title={error} />}
    {list.data && prefsQuery.data && <WeekSummary today={today} prefs={prefs} byDay={byDay} />}
    <Card className="training-calendar-main">
      <CalendarGrid {...{ date, today, start, mode, days, byDay, navigate }} selectDay={setSelected} selectMode={value => {
        setOverride(value)
        try { localStorage.setItem('traning.calendar', value) } catch { /* private storage may be blocked */ }
      }} />
      {active && <WorkoutCard key={active.id} row={active} prefs={prefs} featured details={() => details(active)}
        {...primaryFor(active)} finish={() => open(active.id, true)} />}
      <section className="training-selected-day" aria-label={'Занятия на ' + readableDay(date)}>
        {listDay.length > 0 && <h2>{date === today ? 'Занятия сегодня' : 'Занятия · ' + readableDay(date)}</h2>}
        {listDay.map(row => <WorkoutCard key={row.id} row={row} prefs={prefs} details={() => details(row)}
          {...primaryFor(row)} busy={row.status === 'planned' && write.isPending}
          move={row.status === 'planned' && !write.isPending ? target => move(row, target) : undefined} />)}
        {list.data && !listDay.length && !byDay(date).length && <p>На выбранный день тренировок нет</p>}
      </section>
    </Card>
    <div className="training-calendar-lower">
      <Card className="training-quick-card" title={<><ThunderboltFilled /> Быстрые действия</>}>
        <div className="training-quick-grid">{quickActions}</div>
      </Card>
      <Card title={<><CalendarOutlined /> Ближайшие занятия</>} extra={upcoming.length > 3 &&
        <Button type="link" icon={<ArrowRightOutlined />} iconPlacement="end" onClick={() => setPanel('upcoming')}>Все</Button>}>
        {upcoming.length ? workoutLinks(upcoming.slice(0, 3)) : <Typography.Text type="secondary">План свободен</Typography.Text>}
      </Card>
    </div>
    <div className="training-quick-dock">
      <Button type="primary" aria-label="Запланировать" icon={<PlusOutlined />} onClick={actions[0].run}>Запланировать</Button>
      <Button aria-label="Быстрые действия" icon={<ThunderboltFilled />} onClick={() => setPanel('actions')} />
    </div>
  </TrainingLayout>
}
