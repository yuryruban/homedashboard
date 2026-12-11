import { useRef, useState } from 'react'
import { AppstoreOutlined, CaretRightFilled, ControlOutlined, FireOutlined, HeartOutlined, PlusOutlined, SearchOutlined, ThunderboltFilled } from '@ant-design/icons'
import { Alert, Button, Grid, Input, InputNumber, Modal, Radio, Segmented, Select, theme } from 'antd'
import type { Template, Workout } from '../contracts'
import { addDays, fromLocal, localDate } from '../calculations'
import type { Saved } from './calendar'
import { TrainingDrawer } from './layout'
import { blankTemplate } from './routine-controls'
import { DataState, Empty, options, sportNames, useData, useWrite } from './shared'
import { fromTemplate, normal, templateUsage } from './template-tools'
import './quick-start.css'

export type StartMode = 'template' | 'new'
type Action = 'active' | 'planned' | 'completed' | 'series'
const labels = {
  active: ['Быстрый старт тренировки', 'Начать тренировку'],
  planned: ['Новое занятие', 'Запланировать занятие'],
  completed: ['Добавить результат', 'Добавить результат'],
  series: ['Запланировать серию занятий', 'Запланировать серию'],
} as const
const icons = { strength: ControlOutlined, run: ThunderboltFilled, boxing: FireOutlined, functional: ControlOutlined,
  cardio: HeartOutlined, mobility: HeartOutlined, warmup: FireOutlined, other: AppstoreOutlined }
const plural = new Intl.PluralRules('ru')

export function QuickStart({ initial, workouts, close, open, action: initialAction = 'active', date, timeZone, chooseWhen }: {
  initial: StartMode; workouts: Workout[]; close: () => void; open: (id: string) => void
  action?: Action; date: string; timeZone: string; chooseWhen?: boolean
}) {
  const [action, setAction] = useState<Action>(initialAction)
  const { token } = theme.useToken()
  const classes = 'quick-start-dialog' + (chooseWhen ? ' quick-start-overview' : '')
  const dialogStyle = chooseWhen ? {
    '--quick-surface': token.colorBgElevated, '--quick-border': token.colorBorderSecondary, '--quick-fill': token.colorFillQuaternary,
    '--quick-text-secondary': token.colorTextSecondary, '--quick-highlight': token.colorPrimaryBg, '--quick-primary': token.colorPrimary,
  } as React.CSSProperties : undefined
  const title = <span className="quick-start-title"><ThunderboltFilled aria-hidden="true" /> {labels[action][0]}</span>
  const desktop = Grid.useBreakpoint().md
  const [mode, setMode] = useState(initial)
  const [name, setName] = useState('')
  const [search, setSearch] = useState('')
  const [selected, select] = useState<string>()
  const [dateError, setDateError] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const [start, setStart] = useState(date + 'T18:00')
  const [duration, setDuration] = useState<number | null>(null)
  const [sport, setSport] = useState<Template['sport']>()
  const [days, setDays] = useState<number[]>([new Date(date + 'T00:00Z').getUTCDay()])
  const [seriesStart, setSeriesStart] = useState('')
  const [seriesEnd, setSeriesEnd] = useState('')
  const [clock, setClock] = useState('18:00')
  const [showTemplates, setShowTemplates] = useState(false)
  const templates = useData<Template[]>('templates')
  const save = useWrite<Saved>('workouts')
  const series = useWrite<{ count: number }>('series/weekly', 'POST')
  const busy = useRef(false)
  const attempt = useRef<{ key: string; value: Workout }>(undefined)
  const usage = templateUsage(workouts)
  const rows = (templates.data ?? []).filter(row => !row.archived && normal(row.name).includes(normal(search))).sort((a, b) =>
    Number(!!b.favorite) - Number(!!a.favorite) ||
    (usage.get(b.id)?.last ?? '').localeCompare(usage.get(a.id)?.last ?? '') ||
    a.name.localeCompare(b.name, 'ru'))
  const template = rows.find(row => row.id === (selected ?? rows[0]?.id))
  const ready = mode === 'new' ? !!name.trim() : !!template
  const beginning = seriesStart || localDate(new Date(), timeZone)
  const year = new Date(beginning + 'T00:00Z')
  year.setUTCFullYear(year.getUTCFullYear() + 1)
  const ending = seriesEnd || (Number.isFinite(year.getTime()) ? addDays(year.toISOString().slice(0, 10), -1) : '')
  const length = Math.floor((Date.parse(ending) - Date.parse(beginning)) / 86400000) + 1
  const dates = length > 0 && length <= 3660 ? Array.from({ length }, (_, i) => addDays(beginning, i))
    .filter(day => days.includes(new Date(day + 'T00:00Z').getUTCDay())) : []
  const source = () => mode === 'new' ? { ...blankTemplate(), name: name.trim() } : template!
  const submit = () => {
    if (busy.current || !ready) return
    if (action === 'series') {
      if (!dates.length || !clock) { setDateError('Выберите дни и корректный период серии'); return }
      const key = JSON.stringify([mode, name.trim(), template?.id, dates, clock])
      if (attempt.current?.key !== key) {
        const value = fromTemplate(source())
        attempt.current = { key, value: { ...value, status: 'planned', runningSince: undefined,
          scheduled: true, templateId: mode === 'new' ? value.id : value.templateId } }
      }
      busy.current = true
      series.mutate({ base: attempt.current.value, seriesId: attempt.current.value.id, days: dates,
        time: clock, timeZone, createTemplate: mode === 'new' }, { onSuccess: close, onSettled: () => { busy.current = false } })
      return
    }
    const key = JSON.stringify([action, mode, mode === 'new' ? name.trim() : template?.id, start, duration, sport])
    if (attempt.current?.key !== key) {
      const value = fromTemplate(source())
      if (action === 'active') {
        attempt.current = { key, value: { ...value, quickStart: mode, templateId: mode === 'new' ? value.id : value.templateId } }
      } else {
        try {
          const startsAt = fromLocal(start, timeZone)
          const minutes = duration ?? value.minutes
          const endsAt = new Date(Date.parse(startsAt) + minutes * 60_000).toISOString()
          const makeTemplate = chooseWhen && action === 'planned' && mode === 'new'
          attempt.current = { key, value: { ...value, status: action, startsAt, endsAt, runningSince: undefined,
            minutes, sport: sport ?? value.sport,
            quickStart: makeTemplate ? 'new' : undefined,
            templateId: makeTemplate ? value.id : mode === 'template' ? value.templateId : undefined,
            templateUsedAt: mode === 'template' ? value.templateUsedAt : undefined,
            scheduled: action === 'planned', elapsed: action === 'completed' ? minutes * 60 : 0,
            finishedAt: action === 'completed' ? endsAt : undefined } }
        } catch (error) { setDateError((error as Error).message); return }
      }
    }
    busy.current = true
    save.mutate(attempt.current.value, { onSuccess: ({ workout }) => { close(); if (action !== 'planned') open(workout.id) },
      onSettled: () => { busy.current = false } })
  }
  const body = <form className="quick-start-body" onSubmit={event => { event.preventDefault(); submit() }}>
    {chooseWhen && <Segmented<Action> block value={action} aria-label="Когда тренироваться" disabled={save.isPending}
      onChange={value => { setAction(value); setDateError('') }} options={[
        { value: 'active', label: 'Начать сейчас' }, { value: 'planned', label: 'Запланировать' },
      ]} />}
    {chooseWhen && action === 'planned' && <label>Дата и время
      <Input type="datetime-local" aria-label="Дата и время" value={start} disabled={save.isPending}
        onChange={event => { setStart(event.target.value); setDateError('') }} /></label>}
    <Segmented block value={mode} disabled={save.isPending} aria-label="Способ запуска" onChange={setMode} options={[
      { value: 'template', label: 'По шаблону', icon: <AppstoreOutlined aria-hidden="true" /> },
      { value: 'new', label: 'Новая тренировка', icon: <PlusOutlined aria-hidden="true" /> },
    ]} />
    {mode === 'new' ? <Input aria-label="Название тренировки" placeholder="Название тренировки" value={name} maxLength={160}
      disabled={save.isPending} onChange={event => setName(event.target.value)} /> : <>
      {action === 'series' && template && <Button className="series-selected" onClick={() => setShowTemplates(!showTemplates)}>
        {template.name} · {sportNames[template.sport]} · {template.items.length} упр. · {template.minutes} мин
      </Button>}
      {(action !== 'series' || showTemplates || !template) && <><Input prefix={<SearchOutlined aria-hidden="true" />} aria-label="Поиск шаблона" placeholder="Поиск шаблона…" value={search} allowClear
        disabled={save.isPending} onChange={event => { setSearch(event.target.value); select(undefined) }} />
      <DataState query={templates} />
      {templates.data && !rows.length && <Empty text="Шаблоны не найдены" />}
      <Radio.Group aria-label="Шаблон тренировки" value={template?.id} onChange={event => select(event.target.value)} disabled={save.isPending}>
        {rows.map(row => {
          const Icon = icons[row.sport]
          const count = row.items.length
          const category = plural.select(count)
          const noun = category === 'one' ? 'упражнение' : category === 'few' ? 'упражнения' : 'упражнений'
          return <Radio key={row.id} value={row.id}><span className="quick-start-row">
            <span className="quick-start-icon" data-sport={row.sport} title={sportNames[row.sport]}><Icon aria-hidden="true" /></span>
            <span><strong>{row.name}</strong><small>{count} {noun} · ~ {row.minutes} мин</small></span>
          </span></Radio>
        })}
      </Radio.Group>
      </>}
    </>}
    {save.error && <Alert type="error" title={save.error.message} />}
    {series.error && <Alert type="error" title={series.error.message} />}
    {dateError && <Alert type="error" title={dateError} />}
    {action === 'series' && <div className="series-options">
      <strong>Дни недели</strong><div className="series-week">{['Пн','Вт','Ср','Чт','Пт','Сб','Вс'].map((label, i) => {
        const day = (i + 1) % 7
        return <Button key={day} aria-pressed={days.includes(day)} type={days.includes(day) ? 'primary' : 'default'}
          onClick={() => setDays(days.includes(day) ? days.filter(value => value !== day) : [...days, day])}>{label}</Button>
      })}</div>
      <label>Время начала<Input type="time" aria-label="Время начала" value={clock} onChange={event => setClock(event.target.value)} /></label>
      <Button type="text" aria-expanded={showSettings} aria-controls="series-settings"
        onClick={() => setShowSettings(value => !value)}>{showSettings ? 'Скрыть настройки' : 'Показать все настройки'}</Button>
      <div id="series-settings" className="series-dates" hidden={!showSettings}>
        <label>Начало<Input type="date" aria-label="Начало серии" value={seriesStart} onChange={event => setSeriesStart(event.target.value)} /></label>
        <label>Окончание<Input type="date" aria-label="Окончание серии" value={seriesEnd} onChange={event => setSeriesEnd(event.target.value)} /></label>
      </div>
      <div className="series-preview" aria-live="polite">Расписание · {['Вс','Пн','Вт','Ср','Чт','Пт','Сб'].filter((_, i) => days.includes(i)).join(', ') || 'дни не выбраны'} · {days.length} в неделю · {clock}<br />
        {beginning} — {ending} · Всего занятий {dates.length}</div>
    </div>}
    {action !== 'active' && action !== 'series' && <Button type="text" aria-expanded={showSettings} aria-controls="quick-start-settings"
      onClick={() => setShowSettings(value => !value)}>{showSettings ? 'Скрыть настройки' : 'Показать все настройки'}</Button>}
    {action !== 'active' && action !== 'series' && <div id="quick-start-settings" className="quick-start-fields" hidden={!showSettings}>
      {!chooseWhen && <label>Дата и время ({timeZone})<Input type="datetime-local" aria-label="Дата и время" value={start} disabled={save.isPending}
        onChange={event => { setStart(event.target.value); setDateError('') }} /></label>}
      <label>Продолжительность, мин<InputNumber aria-label="Продолжительность, мин" min={1} max={1440} precision={0}
        placeholder={String(template?.minutes ?? 60)} value={duration} disabled={save.isPending} onChange={setDuration} /></label>
      <label>Вид спорта<Select aria-label="Вид спорта" allowClear placeholder={sportNames[template?.sport ?? 'strength']}
        value={sport} options={options(sportNames)} disabled={save.isPending} onChange={setSport} /></label>
    </div>}
  </form>
  const footer = <Button type="primary" block icon={<CaretRightFilled aria-hidden="true" />} loading={save.isPending || series.isPending} disabled={!ready || action === 'series' && !dates.length}
    onClick={submit}>{labels[action][1]}</Button>
  const cancel = () => { if (!busy.current) close() }
  return desktop ? <Modal open title={title} className={classes} style={dialogStyle} width={640} footer={footer} onCancel={cancel}>{body}</Modal> :
    <TrainingDrawer open title={title} className={classes} style={dialogStyle} mobileSize="min(90dvh, 720px)" footer={footer} onClose={cancel}>{body}</TrainingDrawer>
}
