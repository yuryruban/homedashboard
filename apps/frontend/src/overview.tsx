import { Fragment, useEffect, useState } from 'react'
import { BellOutlined, CheckOutlined, ClockCircleOutlined, PlayCircleOutlined,
  PlusOutlined, SettingOutlined, SwapOutlined, UnorderedListOutlined } from '@ant-design/icons'
import { Alert, App, Button, ColorPicker, Empty, Flex, Grid, Progress, Segmented, Switch, Tooltip, theme } from 'antd'
import { useMutation, useQueries, useQueryClient } from '@tanstack/react-query'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { Failure, Icon, Loading } from '../../../packages/ui'
import { DashboardDialog } from '../../../packages/ui/DashboardDialog'
import { calendarClock } from '../../../packages/sdk/calendar'
import type { DashboardPreference } from '../../../packages/sdk/system'
import type { DashboardData } from '../../../packages/ui/runtime'
import type { Catalog } from './api'
import { request } from './api'
import { Boundary, Widgets } from './dashboard'
import { Calendar, modeOptions } from './overview-calendar'
import type { CalendarItem } from './overview-calendar'
import { formatDay, shiftPeriod, visibleDays } from './overview-dates'
import type { CalendarMode } from './overview-dates'
import { browserZone, currentDay, QuickActions, sourcePrefs } from './overview-runtime'
import type { QuickRequest, Source, useDashboardSources } from './overview-runtime'
import { Sortable } from './Sortable'
import './overview.css'

const blockNames = { events: 'События дня', quick: 'Быстрые действия', attention: 'Требует внимания',
  progress: 'Прогресс дня', widgets: 'Виджеты модулей' }
const commandIcons = { check: <CheckOutlined />, play: <PlayCircleOutlined />, move: <SwapOutlined /> }
const ordered = (left: CalendarItem, right: CalendarItem) =>
  (left.time ?? '99:00').localeCompare(right.time ?? '99:00') || left.title.localeCompare(right.title, 'ru')

export function Overview({ catalog, definitions, settings, date: selectedDate, select, openQuick, save, saving, saveError, retrySettings }: {
  catalog: Catalog; definitions: ReturnType<typeof useDashboardSources>; settings: DashboardPreference
  date?: string; select(date: string): void; openQuick(request: QuickRequest): void
  save(value: DashboardPreference): void; saving: boolean; saveError: Error | null; retrySettings(): void
}) {
  const { token } = theme.useToken()
  const wide = Grid.useBreakpoint().xl
  const { message } = App.useApp()
  const client = useQueryClient()
  const navigate = useNavigate()
  const hash = useLocation().hash
  const [now, setNow] = useState(() => new Date())
  const [configuring, setConfiguring] = useState(false)
  const [operation, setOperation] = useState<{ event: CalendarItem; command: string }>()
  useEffect(() => {
    const timer = window.setInterval(() => setNow(new Date()), 15_000)
    const update = () => setNow(new Date())
    window.addEventListener('focus', update)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update) }
  }, [])
  useEffect(() => {
    if (hash === '#calendar') document.getElementById('calendar')?.scrollIntoView({ block: 'start' })
  }, [hash])
  const today = currentDay(now)
  const date = selectedDate ?? today
  const time = calendarClock(now, browserZone)
  const mode = settings.lastMode ?? settings.defaultMode
  const days = visibleDays(date, mode)
  const range = { from: days[0], to: days[days.length - 1], today, timeZone: browserZone }
  const active = definitions.sources.filter(source => sourcePrefs(settings, source).events)
  const batches = useQueries({ queries: active.map(source => ({
    queryKey: ['module', source.module, 'dashboard', source.id, range],
    queryFn: () => source.dashboard.load({ request }, range), refetchInterval: 60_000,
  })) })
  const items = (source: Source, events: DashboardData['events'] = []) => {
    const color = sourcePrefs(settings, source).color
    return events.map(event => ({ ...event, source, color, key: source.key + ':' + event.id }))
  }
  const events = batches.flatMap((query, index) => items(active[index], query.data?.events))
    .filter(event => settings.showCompleted || !event.completed)
  const byDay = new Map<string, CalendarItem[]>()
  for (const event of events.sort(ordered)) {
    const row = byDay.get(event.date)
    if (row) row.push(event)
    else byDay.set(event.date, [event])
  }
  const command = useMutation({
    mutationFn: async ({ event, name }: { event: CalendarItem; name: string }) => {
      const action = event.source.dashboard.commands?.[name]
      if (action && 'run' in action) return action.run({ request }, event)
    },
    onSuccess: (route, { event }) => {
      void client.invalidateQueries({ queryKey: ['module', event.source.module] })
      if (route) navigate(route)
    },
    onError: error => { void message.error(error.message) },
  })
  function run(event: CalendarItem, name: string) {
    const action = event.source.dashboard.commands?.[name]
    if (!action) return
    if ('Form' in action) setOperation({ event, command: name })
    else if (!command.isPending) command.mutate({ event, name })
  }
  function open(event: CalendarItem) {
    if (event.openWithPrimary && event.primary) run(event, event.primary)
    else if (event.route) navigate(event.route)
  }
  const row = (event: CalendarItem, showDate = false) => <div className="overview-event" key={event.key}
    data-completed={event.completed || undefined} style={{ '--event-color': event.color } as React.CSSProperties}>
    <button type="button" className="overview-event-main" disabled={!event.route && !event.openWithPrimary ||
      command.isPending && event.openWithPrimary} onClick={() => open(event)}>
      <span className="overview-event-icon"><Icon name={event.source.icon} /></span>
      <span className="overview-event-copy"><strong>{event.title}</strong>
        <small>{[showDate && formatDay(event.date, { day: 'numeric', month: 'short' }), event.time, event.detail].filter(Boolean).join(' · ')}</small>
      </span>
    </button>
    {[...(event.primary ? [event.primary] : []), ...(event.commands ?? [])].map(name => {
      const action = event.source.dashboard.commands?.[name]
      if (!action) return null
      return <Tooltip key={name} title={action.label}>
        <Button type="text" className="overview-event-command" aria-label={action.label + ': ' + event.title}
          icon={action.icon && commandIcons[action.icon]} disabled={command.isPending} onClick={() => run(event, name)}
          loading={command.isPending && command.variables.event.key === event.key && command.variables.name === name}>
          {!action.icon && action.label}
        </Button>
      </Tooltip>
    })}
  </div>

  const selected = byDay.get(date) ?? []
  const pending = definitions.pending || batches.some(batch => batch.isPending)
  const timed = selected.filter(item => item.time)
  const untimed = selected.filter(item => !item.time)
  const nowLine = mode === 'day' && date === today
  const before = nowLine ? timed.findIndex(item => item.time! >= time) : -1
  const marker = <div key="now" className="overview-now"><ClockCircleOutlined /> Сейчас {time}</div>
  const attention = batches.flatMap((batch, index) => batch.data?.attention?.length
    ? [{ source: active[index], events: items(active[index], batch.data.attention).sort((a, b) => a.date.localeCompare(b.date) || ordered(a, b)) }] : [])
  const metrics = batches.flatMap((batch, index) => (batch.data?.progress ?? []).map(metric => ({ ...metric, source: active[index] })))
  const plan = batches.reduce((acc, batch) => ({
    done: acc.done + (batch.data?.plan?.done ?? 0), total: acc.total + (batch.data?.plan?.total ?? 0),
  }), { done: 0, total: 0 })
  const eventBlock = <section className="overview-panel overview-block" aria-labelledby="overview-events">
    <header className="overview-block-head"><h2 id="overview-events">{date === today ? 'Сегодня' : formatDay(date, { weekday: 'short' })} · {formatDay(date, { day: 'numeric', month: 'long' })}</h2>
      <span>{selected.length}</span></header>
    {selected.length || !pending ? <>
      {timed.map((event, index) => <Fragment key={event.key}>{index === before && marker}{row(event)}</Fragment>)}
      {nowLine && before < 0 && marker}
      {untimed.length > 0 && <><h3>Без времени</h3>{untimed.map(event => row(event))}</>}
      {!selected.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="На этот день событий нет" />}
    </> : <Loading />}
  </section>
  const blocks = {
    events: eventBlock,
    quick: <section className="overview-panel overview-block"><header className="overview-block-head"><h2>Быстрые действия</h2><PlusOutlined /></header>
      <QuickActions sources={definitions.sources} settings={settings} open={openQuick} date={date} /></section>,
    attention: attention.length ? <section className="overview-panel overview-block"><header className="overview-block-head"><h2>Требует внимания</h2><BellOutlined /></header>
      {attention.map(group => <div className="overview-attention-group" key={group.source.key}>
        <h3>{group.source.label} <span>{group.events.length}</span></h3>
        {group.events.slice(0, 2).map(event => row(event, true))}
        {group.events.length > 2 && <details><summary>Ещё {group.events.length - 2}</summary>{group.events.slice(2).map(event => row(event, true))}</details>}
      </div>)}</section> : null,
    progress: metrics.length ? <section className="overview-panel overview-block"><header className="overview-block-head"><h2>Прогресс дня</h2><UnorderedListOutlined /></header>
      <div className="overview-metrics">{metrics.map(metric => <div key={metric.source.key + metric.label}>
        <strong>{metric.done}{metric.total !== undefined && ' / ' + metric.total}</strong><small>{metric.label}</small>
      </div>)}</div>
      {!pending && plan.total > 0 && <div className="overview-plan"><Flex justify="space-between" gap={8}><span>План на сегодня</span><strong>{plan.done} из {plan.total}</strong></Flex>
        <Progress percent={Math.round(plan.done / plan.total * 100)} strokeColor={token.colorPrimary}
          aria-label="Выполнение плана на сегодня" showInfo={false} size="small" /></div>}
    </section> : null,
    widgets: <div className="overview-widget-section"><Widgets catalog={catalog} /></div>,
  }
  const putMode = (value: CalendarMode) => save({ ...settings, lastMode: value })
  const Operation = operation && operation.event.source.dashboard.commands?.[operation.command]
  return <div className="overview" style={{
    '--overview-paper': token.colorBgContainer, '--overview-text': token.colorText,
    '--overview-muted': token.colorTextSecondary, '--overview-edge': token.colorBorderSecondary,
    '--overview-accent': token.colorPrimary, '--overview-accent-bg': token.colorPrimaryBg,
    '--overview-accent-text': token.colorPrimaryText, '--overview-soft': token.colorFillQuaternary,
  } as React.CSSProperties}>
    <header className="overview-heading">
      <div><p>Сегодня · {formatDay(today, { weekday: 'long', day: 'numeric', month: 'long' })}</p><h1>Мой день</h1></div>
      <Button icon={<SettingOutlined />} aria-label="Настройки обзора" onClick={() => setConfiguring(true)} />
    </header>
    {saveError && <Alert type="error" showIcon title="Настройки обзора" description={saveError.message}
      action={<Button onClick={retrySettings}>Обновить</Button>} />}
    <div className="overview-grid">
      <div className="overview-main">
        <Calendar mode={mode} modeChange={putMode} modePending={saving} date={date} today={today} now={time} days={days} byDay={byDay}
          change={select} move={step => select(shiftPeriod(date, mode, step))} home={() => select(today)} open={open}>
          <div className="overview-filters" aria-label="Фильтры календаря">
            {definitions.sources.map(source => {
              const prefs = sourcePrefs(settings, source)
              return <Button key={source.key} className="overview-filter" aria-pressed={prefs.events} disabled={saving}
                icon={<span style={{ backgroundColor: prefs.color }} />} onClick={() =>
                  save({ ...settings, sources: { ...settings.sources, [source.key]: { ...prefs, events: !prefs.events } } })}>{source.label}</Button>
            })}
            {!definitions.pending && !definitions.sources.length && <Link to="/settings">Подключить модули</Link>}
          </div>
          {wide && mode === 'day' && settings.blocks.some(block => block.id === 'events' && block.visible) && <div className="overview-day-desktop">{eventBlock}</div>}
        </Calendar>
        {definitions.errors.map(({ entry, query }) => <Alert key={entry.key} type="warning" title={entry.label}
          description={query.error?.message} action={<Button onClick={() => void query.refetch()}>Повторить</Button>} />)}
        {batches.map((query, i) => query.error && <Alert key={active[i].key} type="warning" title={active[i].label}
          description={query.error.message} action={<Button onClick={() => void query.refetch()}>Повторить</Button>} />)}
        {pending && mode !== 'day' && !events.length && <div className="overview-calendar-loading" role="status">Загрузка событий…</div>}
      </div>
      <aside className={'overview-aside' + (mode === 'day' ? ' overview-aside-day' : '')} aria-label="События и действия">
        {settings.blocks.filter(block => block.visible && !(wide && mode === 'day' && block.id === 'events')).map(block =>
          <div key={block.id} className={'overview-slot overview-slot-' + block.id} hidden={!blocks[block.id]}>{blocks[block.id]}</div>)}
      </aside>
    </div>
    {configuring && <OverviewSettings sources={definitions.sources} settings={settings} saving={saving} save={save} close={() => setConfiguring(false)} />}
    {operation && Operation && 'Form' in Operation && catalog.extensions.some(item => item.key === operation.event.source.key) &&
      <Boundary><Operation.Form event={operation.event} date={operation.event.date} navigate={navigate} close={() => setOperation(undefined)} /></Boundary>}
  </div>
}

function OverviewSettings({ sources, settings, saving, save, close }: {
  sources: Source[]; settings: DashboardPreference; saving: boolean; save(value: DashboardPreference): void; close(): void
}) {
  return <DashboardDialog title="Настройки обзора" close={close}>
    <div className="overview-settings">
      <div><h3>Режим календаря по умолчанию</h3>
        <Segmented<CalendarMode> block options={modeOptions} value={settings.defaultMode} disabled={saving}
          onChange={defaultMode => save({ ...settings, defaultMode, lastMode: null })} /></div>
      <Flex align="center" gap={12} justify="space-between">
        <span>Показывать завершённые события</span>
        <Switch aria-label="Показывать завершённые события" checked={settings.showCompleted} disabled={saving}
          onChange={showCompleted => save({ ...settings, showCompleted })} />
      </Flex>
      {sources.length > 0 && <div><h3>Модули</h3>
        {sources.map(source => {
          const value = sourcePrefs(settings, source)
          const update = (patch: Partial<typeof value>) =>
            save({ ...settings, sources: { ...settings.sources, [source.key]: { ...value, ...patch } } })
          return <div className="overview-source-setting" key={source.key}>
            <strong>{source.label}</strong><label>Цвет <ColorPicker aria-label={'Цвет · ' + source.label} disabled={saving}
              allowClear={false} disabledAlpha defaultValue={value.color} onChangeComplete={color => {
                const hex = color.toHexString()
                if (hex !== value.color) update({ color: hex })
              }} /></label>
            <label>События <Switch aria-label={'События · ' + source.label} checked={value.events} disabled={saving} onChange={events => update({ events })} /></label>
            {source.dashboard.quick && <label>Создание <Switch aria-label={'Создание · ' + source.label}
              checked={value.quick} disabled={saving} onChange={quick => update({ quick })} /></label>}
          </div>
        })}
      </div>}
      <div><h3>Порядок и видимость блоков</h3>
        <Sortable items={settings.blocks} identify={item => item.id} move={blocks => { if (!saving) save({ ...settings, blocks }) }}
          render={item => <Flex align="center" justify="space-between" gap={8}>
            <span>{blockNames[item.id]}</span><Switch checked={item.visible} disabled={saving} aria-label={blockNames[item.id]}
              onChange={visible => save({ ...settings, blocks: settings.blocks.map(block => block.id === item.id ? { ...block, visible } : block) })} />
          </Flex>} />
      </div>
    </div>
  </DashboardDialog>
}
