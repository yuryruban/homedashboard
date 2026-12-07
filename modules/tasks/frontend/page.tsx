import { useEffect, useState } from 'react'
import { App, Badge, Button, Card, Collapse, Flex, Input, List, Popover, Segmented, Select, Typography, theme } from 'antd'
import {
  BellOutlined, FilterOutlined, PlusOutlined, SearchOutlined, SettingOutlined,
} from '@ant-design/icons'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { EmptyState, Failure, Icon, Loading, Page } from '../../../packages/ui'
import { useRuntime } from '../../../packages/ui/runtime'
import { views } from '../constants'
import type { Preferences, Task, TaskCreate, TaskMove, TaskReminder, TaskSettings } from '../contracts'
import { addDays, fromLocal, localDay, monthOf } from '../dates'
import { cache, endpoint, settingsPath, taskPath, usePreferences, useTaskMutation, useTasks } from './api'
import { DragLayer, Drop } from './drag'
import { TaskEditor } from './editor'
import { dateLabel, groupNames, modeNames, options, priorityOptions, sortNames, viewNames } from './labels'
import { BoardView, CalendarView, ListView, calendarRange } from './views'
import type { RowActions } from './views'
import { QuickAdd } from './widgets'
import './tasks.css'

type Filters = { status?: string; priority?: number; list?: string; tag?: string; from?: string; to?: string }

function ReminderMenu({ timeZone, openTask }: { timeZone: string; openTask: (id: string) => void }) {
  const runtime = useRuntime()
  const client = useQueryClient()
  const { message } = App.useApp()
  const [open, setOpen] = useState(false)
  const result = useQuery({
    queryKey: [...cache, 'reminders'],
    queryFn: () => runtime.request<{ reminders: TaskReminder[]; more: boolean }>(endpoint + '/reminders'),
    refetchInterval: 8000,
  })
  const mark = useMutation({
    mutationFn: (id: string) => runtime.request(`${endpoint}/reminders/${id}/read`, 'PUT'),
    onSuccess: () => client.invalidateQueries({ queryKey: [...cache, 'reminders'] }),
    onError: error => message.error(error.message),
  })
  const content = result.isPending ? <Loading /> : result.error ? <Failure error={result.error} retry={() => void result.refetch()} />
    : result.data.reminders.length ? <List size="small" dataSource={result.data.reminders}
      renderItem={reminder => <List.Item>
        <Flex vertical gap={2} style={{ flex: 1, minWidth: 0 }}>
          <button className="tasks-title-button" type="button" onClick={() => { setOpen(false); openTask(reminder.taskId) }}>{reminder.title}</button>
          <Typography.Text type="secondary">{dateLabel(reminder.dueAt, timeZone, true)}</Typography.Text>
        </Flex>
        <Button size="small" type="text" disabled={mark.isPending} onClick={() => mark.mutate(reminder.id)}>Прочитано</Button>
      </List.Item>} /> : <Typography.Text type="secondary">Новых напоминаний нет</Typography.Text>
  return <Popover open={open} onOpenChange={setOpen} title="Напоминания" trigger="click" placement="bottomRight" content={<div className="tasks-reminder-popover">{content}</div>}>
    <Badge count={result.data?.more ? '50+' : result.data?.reminders.length}>
      <Button icon={<BellOutlined />} aria-label="Напоминания" />
    </Badge>
  </Popover>
}

function FilterControls({ filters, set, preferences }: { filters: Filters; set: (filters: Filters) => void; preferences: Preferences }) {
  const { settings } = preferences
  const listOptions = [{ label: 'Входящие', value: 'inbox' }, ...settings.lists.map(list => ({ label: list.name, value: list.id }))]
  return <div className="tasks-inline-fields">
    <label>Статус<Select allowClear value={filters.status} options={settings.statuses.map(item => ({ label: item.name, value: item.id }))}
      onChange={status => set({ ...filters, status })} /></label>
    <label>Приоритет<Select allowClear value={filters.priority} options={priorityOptions} onChange={priority => set({ ...filters, priority })} /></label>
    <label>Список<Select allowClear value={filters.list} options={listOptions} onChange={list => set({ ...filters, list })} /></label>
    <label>Тег<Select allowClear value={filters.tag} options={settings.tags.map(item => ({ label: item.name, value: item.id }))}
      onChange={tag => set({ ...filters, tag })} /></label>
    <label>С даты<Input type="date" value={filters.from ?? ''} max={filters.to} onChange={event =>
      set({ ...filters, from: event.target.value || undefined })} /></label>
    <label>По дату<Input type="date" value={filters.to ?? ''} min={filters.from} onChange={event =>
      set({ ...filters, to: event.target.value || undefined })} /></label>
    <Button onClick={() => set({})}>Сбросить фильтры</Button>
  </div>
}

function LoadMore({ result }: { result: ReturnType<typeof useTasks> }) {
  return result.hasNextPage ? <Button loading={result.isFetchingNextPage} onClick={() => void result.fetchNextPage()}>
    Показать ещё
  </Button> : null
}
function items(result: ReturnType<typeof useTasks>) {
  return [...new Map(result.data?.pages.flatMap(page => page.tasks.map(task => [task.id, task] as const))).values()]
}

function Unscheduled({ filters, preferences, actions, manual }: {
  filters: Record<string, string | undefined>; preferences: Preferences; actions: RowActions; manual: boolean;
}) {
  const result = useTasks({ ...filters, unscheduled: 'true' })
  const tasks = items(result)
  return <Collapse size="small" items={[{ key: 'unscheduled', label: 'Задачи без даты', children: <Flex vertical gap={8}>
    {result.isPending ? <Loading /> : result.error ? <Failure error={result.error} retry={() => void result.refetch()} />
      : <ListView tasks={tasks} group="none" preferences={preferences} actions={actions} manual={manual} />}
    <LoadMore result={result} />
  </Flex> }]} />
}

function Workspace({ preferences }: { preferences: Preferences }) {
  const { settings, timeZone } = preferences
  const { modal, message } = App.useApp()
  const { token } = theme.useToken()
  const [params, setParams] = useSearchParams()
  const [mode, setMode] = useState<TaskSettings['defaultMode']>()
  const [sort, setSort] = useState<TaskSettings['sort']>()
  const [group, setGroup] = useState<TaskSettings['group']>()
  const [search, setSearch] = useState('')
  const [q, setQuery] = useState('')
  const [month, setMonth] = useState(() => monthOf(localDay(new Date(), timeZone)))
  const [filters, setFilters] = useState<Filters>({})
  const [context, setContext] = useState<Omit<TaskCreate, 'title'>>({})
  const [listId, setListId] = useState<string>()
  const mutation = useTaskMutation()
  const requested = params.get('view')
  const view = views.find(value => value === requested) ?? settings.defaultView
  const display = mode ?? settings.defaultMode
  const order = sort ?? (view === 'completed' ? 'updated' : settings.sort)
  const grouping = group ?? settings.group
  const calendar = calendarRange(month, settings.weekStart)
  const scope = { view, q, sort: order, status: filters.status, tag: filters.tag,
    list: filters.list ?? (view === 'lists' ? listId : undefined), priority: filters.priority?.toString() }
  const from = display === 'calendar' ? [filters.from ?? calendar.first, calendar.first].sort()[1] : filters.from
  const to = display === 'calendar' ? [filters.to ?? calendar.last, calendar.last].sort()[0] : filters.to
  const result = useTasks({ ...scope, from, to })
  const tasks = items(result)
  const activeLists = settings.lists.filter(list => !list.archived)
  const selected = params.get('task')
  const newTask = params.get('action') === 'new-task'
  const manual = order === 'manual'
  const listContext = view === 'lists' && listId && activeLists.some(list => list.id === listId) ? { listId } : {}
  const today = localDay(new Date(), timeZone)
  const creationContext = view === 'today' ? { dueAt: fromLocal(today + 'T23:59', timeZone).toISOString() }
    : view === 'upcoming' ? { dueAt: fromLocal(addDays(today, 1) + 'T09:00', timeZone).toISOString() } : listContext

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 250)
    return () => clearTimeout(timer)
  }, [search])

  function changeParams(changes: Record<string, string | null>) {
    setParams(current => {
      const next = new URLSearchParams(current)
      for (const [key, value] of Object.entries(changes)) {
        if (value === null) next.delete(key)
        else next.set(key, value)
      }
      return next
    }, { replace: true })
  }

  function openTask(id: string) {
    setContext({})
    changeParams({ task: id, action: null })
  }
  function add(input: Omit<TaskCreate, 'title'> = {}) {
    setContext({ ...creationContext, ...input })
    changeParams({ task: null, action: 'new-task' })
  }
  function go(next: TaskSettings['defaultView'], list?: string) {
    setListId(list)
    setContext({})
    setFilters({})
    changeParams({ view: next, action: null, task: null })
  }
  function move(id: string, input: TaskMove) {
    if (!mutation.isPending) mutation.mutate({ kind: 'move', id, input })
  }

  const actions: RowActions = {
    open: openTask, move, busy: mutation.isPending,
    priority: (id, priority) => mutation.mutate({ kind: 'update', id, input: { priority } }),
    complete: task => task.statusId === 'done'
      ? mutation.mutate({ kind: 'update', id: task.id, input: { statusId: settings.defaultStatus } })
      : mutation.mutate({ kind: 'complete', id: task.id }),
    archive: task => mutation.mutate({ kind: 'archive', id: task.id, archived: !task.archivedAt }),
    duplicate: task => mutation.mutate({ kind: 'duplicate', id: task.id }, {
      onSuccess: value => { if (value) openTask(value.id); message.success('Копия создана') },
    }),
    remove: task => modal.confirm({
      title: 'Удалить задачу?', content: task.title, okText: 'Удалить', okButtonProps: { danger: true },
      cancelText: 'Отмена', onOk: () => mutation.mutateAsync({ kind: 'delete', id: task.id }),
    }),
  }
  const filterCount = Object.values(filters).filter(value => value !== undefined).length
  return <Page title="Трекер задач" actions={<>
    <ReminderMenu timeZone={timeZone} openTask={openTask} />
    <Link to={settingsPath}><Button icon={<SettingOutlined />} aria-label="Настройки задач" /></Link>
    <Button type="primary" icon={<PlusOutlined />} onClick={() => add()}>Новая задача</Button>
  </>}>
    <div className="tasks-workspace" style={{
      '--tasks-border': token.colorBorderSecondary, '--tasks-panel': token.colorBgContainer, '--tasks-surface': token.colorFillQuaternary,
      '--tasks-accent-bg': token.colorPrimaryBg, '--tasks-accent': token.colorPrimary, '--tasks-text': token.colorText,
      '--tasks-muted': token.colorTextSecondary, '--tasks-shadow': token.boxShadowSecondary,
    } as React.CSSProperties}>
      <DragLayer onMove={move}>
        <div className="tasks-layout">
          <aside className="tasks-nav">
            <nav className="tasks-view-nav" aria-label="Разделы задач">
              {views.map(key => key === 'inbox'
                ? <Drop move={{ listId: null }} key={key}><Button type={view === key ? 'primary' : 'text'} onClick={() => go(key)}>{viewNames[key]}</Button></Drop>
                : <Button key={key} type={view === key ? 'primary' : 'text'} onClick={() => go(key)}>{viewNames[key]}</Button>)}
            </nav>
            <nav className="tasks-list-nav" aria-label="Пользовательские списки">
              {activeLists.map(list => <Drop move={{ listId: list.id }} key={list.id}>
                <Button type={view === 'lists' && listId === list.id ? 'primary' : 'text'} onClick={() => go('lists', list.id)}
                  icon={<span style={{ color: view === 'lists' && listId === list.id ? undefined : list.color }}><Icon name={list.icon} /></span>}>
                  {list.name}
                </Button>
              </Drop>)}
              {view === 'lists' && <Link to={settingsPath} className="tasks-list-link"><PlusOutlined /> Управление списками</Link>}
            </nav>
          </aside>
          <section className="tasks-content">
            {view !== 'completed' && view !== 'archive' && <Card size="small">
              <QuickAdd context={creationContext} />
            </Card>}
            <Flex className="tasks-toolbar" wrap gap={8} align="center">
              <Input className="tasks-search" prefix={<SearchOutlined />} placeholder="Поиск задач" aria-label="Поиск задач"
                value={search} onChange={event => setSearch(event.target.value)} allowClear maxLength={180} />
              <Popover title="Фильтры задач" content={<FilterControls filters={filters} set={setFilters} preferences={preferences} />}
                trigger="click" placement="bottom">
                <Button icon={<FilterOutlined />}>Фильтры{filterCount ? ` · ${filterCount}` : ''}</Button>
              </Popover>
              <Segmented<TaskSettings['defaultMode']> aria-label="Режим отображения" value={display}
                options={options(modeNames)} onChange={setMode} />
              <Select aria-label="Сортировка" value={order} options={options(sortNames)} onChange={setSort} />
              {display === 'list' && <Select aria-label="Группировка" value={grouping} options={options(groupNames)} onChange={setGroup} />}
            </Flex>
            {result.isPending ? <Loading /> : result.error ? <Failure error={result.error} retry={() => void result.refetch()} />
              : display === 'board' ? <BoardView tasks={tasks} preferences={preferences} actions={actions} manual={manual}
                add={statusId => add({ statusId })} />
                : display === 'calendar' ? <CalendarView tasks={tasks} preferences={preferences} actions={actions} month={month}
                  setMonth={setMonth} add={day => add({ dueAt: fromLocal(day + 'T09:00', timeZone).toISOString() })}
                  undated={filters.from || filters.to ? null : <Unscheduled filters={scope} preferences={preferences} actions={actions} manual={manual} />} />
                  : view === 'lists' && !activeLists.length && !tasks.length ? <EmptyState text="Списков пока нет"
                    action={<Link to={settingsPath}><Button>Добавить список</Button></Link>} />
                    : <ListView tasks={tasks} preferences={preferences} actions={actions} manual={manual} group={grouping} />}
            <LoadMore result={result} />
          </section>
        </div>
      </DragLayer>
    </div>
    <TaskEditor open={!!selected || newTask} id={selected} context={context} preferences={preferences}
      close={() => { setContext({}); changeParams({ action: null, task: null }) }} openTask={openTask} />
  </Page>
}

export function TasksPage() {
  const prefs = usePreferences()
  if (prefs.isPending) return <Page title="Трекер задач"><Loading /></Page>
  if (prefs.error) return <Page title="Трекер задач"><Failure error={prefs.error} retry={() => void prefs.refetch()} /></Page>
  return <Workspace preferences={prefs.data} />
}
