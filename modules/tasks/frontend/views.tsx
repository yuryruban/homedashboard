import { useState } from 'react'
import { Button, Card, Dropdown, Flex, Grid, Input, Popover, Select, Tag, Typography } from 'antd'
import {
  ArrowDownOutlined, ArrowLeftOutlined, ArrowRightOutlined, ArrowUpOutlined, CalendarOutlined, CheckOutlined,
  EllipsisOutlined, FileTextOutlined, PaperClipOutlined, PlusOutlined,
} from '@ant-design/icons'
import { EmptyState, Icon } from '../../../packages/ui'
import type { Preferences, Task, TaskMove, TaskSettings } from '../contracts'
import { addDays, addMonths, daysBetween, localDay, monthOf, weekOf } from '../dates'
import { DragHandle, Drop } from './drag'
import { dateLabel, priorities, priorityColors, priorityOptions, weekdayOptions } from './labels'

export type RowActions = {
  open: (id: string) => void
  complete: (task: Task) => void
  archive: (task: Task) => void
  duplicate: (task: Task) => void
  remove: (task: Task) => void
  move: (id: string, input: TaskMove) => void
  priority: (id: string, priority: number) => void
  busy: boolean
}
type RowProps = { task: Task; preferences: Preferences; actions: RowActions; target?: TaskMove; previous?: Task; next?: Task }

export function TaskRow({ task, preferences, actions, target, previous, next }: RowProps) {
  const { timeZone, settings } = preferences
  const status = settings.statuses.find(item => item.id === task.statusId)
  const list = settings.lists.find(item => item.id === task.listId)
  const done = task.statusId === 'done'
  const cancelled = task.statusId === 'cancelled'
  const date = task.dueAt ?? task.startAt
  const overdue = !task.archivedAt && !done && !cancelled && task.dueAt && Date.parse(task.dueAt) < Date.now()
  const checkbox = <Button shape="circle" size="small" className="tasks-complete" disabled={actions.busy || !!task.archivedAt}
    aria-label={done ? `Возобновить ${task.title}` : `Завершить ${task.title}`}
    aria-pressed={done} type={done ? 'primary' : 'default'} icon={done ? <CheckOutlined /> : undefined}
    onClick={() => actions.complete(task)} />
  const edit = <div className="tasks-inline-fields">
    <label>Статус<Select value={task.statusId} disabled={actions.busy} onChange={statusId => actions.move(task.id, { statusId })}
      options={settings.statuses.filter(item => !item.archived || item.id === task.statusId).map(item => ({ label: item.name, value: item.id }))} /></label>
    <label>Список<Select value={task.listId ?? 'inbox'} disabled={actions.busy} onChange={listId => actions.move(task.id, { listId: listId === 'inbox' ? null : listId })}
      options={[{ label: 'Входящие', value: 'inbox' }, ...settings.lists.filter(item => !item.archived || item.id === task.listId).map(item => ({ label: item.name, value: item.id }))]} /></label>
    <label>Приоритет<Select value={task.priority} options={priorityOptions} disabled={actions.busy}
      onChange={value => actions.priority(task.id, value)} /></label>
    <label>Дата<Input type="date" value={date ? localDay(date, timeZone) : ''} disabled={actions.busy}
      onChange={event => { if (event.target.value) actions.move(task.id, { day: event.target.value }) }} /></label>
  </div>
  const items = [
    ...(previous ? [{ key: 'up', label: 'Поднять', icon: <ArrowUpOutlined />, onClick: () => actions.move(task.id, { targetId: previous.id }) }] : []),
    ...(next ? [{ key: 'down', label: 'Опустить', icon: <ArrowDownOutlined />, onClick: () => actions.move(task.id, { targetId: next.id, after: true }) }] : []),
    { key: 'duplicate', label: 'Дублировать', onClick: () => actions.duplicate(task) },
    { key: 'archive', label: task.archivedAt ? 'Восстановить из архива' : 'Архивировать', onClick: () => actions.archive(task) },
    { key: 'delete', label: 'Удалить', danger: true, onClick: () => actions.remove(task) },
  ]
  return <Drop className={`tasks-row${done || cancelled ? ' tasks-row-closed' : ''}`} move={target}>
    <DragHandle task={task} />
    {checkbox}
    <div className="tasks-row-main">
      <button className="tasks-title-button" type="button" onClick={() => actions.open(task.id)}>{task.title}</button>
      <Flex gap={4} align="center" wrap className="tasks-meta">
        {date && <Typography.Text type={overdue ? 'danger' : 'secondary'} className="tasks-date">
          <CalendarOutlined /> {dateLabel(date, timeZone, true)}
        </Typography.Text>}
        {list && <Tag icon={<span style={{ color: list.color }}><Icon name={list.icon} /></span>}>{list.name}</Tag>}
        {task.priority > 0 && <Tag color={priorityColors[task.priority]}>{priorities[task.priority]}</Tag>}
        {task.tagIds.map(id => settings.tags.find(tag => tag.id === id)).map(item =>
          item && <Tag key={item.id} icon={<span className="tasks-dot" style={{ background: item.color }} />}>{item.name}</Tag>)}
        {task.attachments.length > 0 && <Typography.Text type="secondary" aria-label="Есть вложения"><PaperClipOutlined /></Typography.Text>}
        {task.description && <Typography.Text type="secondary" aria-label="Есть описание"><FileTextOutlined /></Typography.Text>}
        {task.checklist.length > 0 && <Typography.Text type="secondary">
          {task.checklist.filter(item => item.done).length}/{task.checklist.length}
        </Typography.Text>}
      </Flex>
    </div>
    <Flex className="tasks-row-actions" gap={2} align="center">
      <Popover trigger="click" placement="bottomRight" content={edit} title="Быстрое редактирование">
        <Button className="tasks-status-button" size="small" type="text" aria-label={`Изменить параметры ${task.title}`}>
          <span className="tasks-dot" style={{ background: status?.color }} /><span>{status?.name ?? task.statusId}</span>
        </Button>
      </Popover>
      <Dropdown menu={{ items }} trigger={['click']} disabled={actions.busy}>
        <Button size="small" type="text" icon={<EllipsisOutlined />} aria-label={`Действия для ${task.title}`} />
      </Dropdown>
    </Flex>
  </Drop>
}

function sections(tasks: Task[], group: TaskSettings['group'], preferences: Preferences) {
  const { settings, timeZone } = preferences
  const buckets = new Map<string, { key: string; label: string; tasks: Task[] }>()
  const put = (key: string, label: string, task: Task) => {
    if (!buckets.has(key)) buckets.set(key, { key, label, tasks: [] })
    buckets.get(key)!.tasks.push(task)
  }
  for (const task of tasks) {
    const time = task.dueAt ?? task.startAt
    if (group === 'status') put(task.statusId, settings.statuses.find(item => item.id === task.statusId)?.name ?? task.statusId, task)
    if (group === 'list') put(task.listId ?? '', settings.lists.find(item => item.id === task.listId)?.name ?? 'Входящие', task)
    if (group === 'priority') put(String(task.priority), priorities[task.priority], task)
    if (group === 'date') put(time ? localDay(time, timeZone) : 'none', time ? dateLabel(time, timeZone) : 'Без даты', task)
    if (group === 'tag') {
      if (!task.tagIds.length) put('', 'Без тегов', task)
      for (const id of task.tagIds) put(id, settings.tags.find(item => item.id === id)?.name ?? 'Тег', task)
    }
  }
  const order = group === 'status' ? settings.statuses.map(item => item.id) : group === 'list'
    ? settings.lists.map(item => item.id) : group === 'tag' ? settings.tags.map(item => item.id) : ['4', '3', '2', '1', '0']
  const rank = (key: string) => order.includes(key) ? order.indexOf(key) : order.length
  return [...buckets.values()].sort((a, b) => group === 'date' ? a.key.localeCompare(b.key) : rank(a.key) - rank(b.key))
}

type ViewProps = { tasks: Task[]; preferences: Preferences; actions: RowActions; manual: boolean }

export function ListView({ tasks, preferences, actions, manual, group }: ViewProps & { group: TaskSettings['group'] }) {
  if (!tasks.length) return <EmptyState text="Задач нет" />
  const items = group === 'none' ? [{ key: 'all', label: '', tasks }] : sections(tasks, group, preferences)
  return <Flex vertical gap={10}>{items.map(section => <Card key={section.key} size="small" title={section.label || undefined}
    className="tasks-list-card" styles={{ body: { padding: 0 } }}>
    {section.tasks.map((task, index) => <TaskRow key={task.id} task={task} preferences={preferences} actions={actions}
      target={manual ? { targetId: task.id } : undefined}
      previous={manual ? section.tasks[index - 1] : undefined} next={manual ? section.tasks[index + 1] : undefined} />)}
  </Card>)}</Flex>
}

export function BoardView({ tasks, preferences, actions, manual, add }: ViewProps & { add: (statusId: string) => void }) {
  const statuses = preferences.settings.statuses.filter(status => !status.archived || tasks.some(task => task.statusId === status.id))
  return <div className="tasks-kanban" aria-label="Доска задач">
    {statuses.map(status => {
      const column = tasks.filter(task => task.statusId === status.id)
      const move = status.archived ? undefined : { statusId: status.id }
      return <Drop move={move} className="tasks-kanban-column" key={status.id}>
        <Flex className="tasks-column-head" align="center" gap={8}>
          <span className="tasks-dot" style={{ background: status.color }} />
          <Typography.Text strong>{status.name}</Typography.Text>
          <Typography.Text type="secondary">{column.length}</Typography.Text>
          {!status.archived && <Button icon={<PlusOutlined />} size="small" type="text"
            aria-label={`Добавить задачу в ${status.name}`} onClick={() => add(status.id)} />}
        </Flex>
        <div className="tasks-column-items">
          {column.map((task, index) => <TaskRow key={task.id} task={task} preferences={preferences} actions={actions}
            target={manual ? { ...move, targetId: task.id } : move}
            previous={manual ? column[index - 1] : undefined} next={manual ? column[index + 1] : undefined} />)}
          {!column.length && <Typography.Text className="tasks-column-empty" type="secondary">Нет задач</Typography.Text>}
        </div>
      </Drop>
    })}
  </div>
}

export function calendarRange(month: string, weekStart: number) {
  const first = weekOf(monthOf(month), weekStart)
  const next = addMonths(monthOf(month), 1)
  const last = addDays(weekOf(addDays(next, -1), weekStart), 6)
  return { first, last }
}

function CalendarTask({ task, open }: { task: Task; open: () => void }) {
  return <Flex className="tasks-calendar-task" align="center" gap={2}>
    <DragHandle task={task} /><button className="tasks-title-button" type="button" onClick={open} title={task.title}>{task.title}</button>
  </Flex>
}

export function CalendarView({ tasks, preferences, actions, month, setMonth, add, undated }: {
  tasks: Task[]; preferences: Preferences; actions: RowActions; month: string; setMonth: (day: string) => void;
  add: (day: string) => void; undated: React.ReactNode;
}) {
  const screens = Grid.useBreakpoint()
  const { timeZone, settings } = preferences
  const today = localDay(new Date(), timeZone)
  const { first, last } = calendarRange(month, settings.weekStart)
  const [selectedDay, setSelectedDay] = useState(today)
  const day = selectedDay.slice(0, 7) === month.slice(0, 7) ? selectedDay : month
  const byDate = new Map<string, Task[]>()
  for (const task of tasks) {
    const instant = task.dueAt ?? task.startAt
    if (!instant) continue
    const date = localDay(instant, timeZone)
    byDate.set(date, [...(byDate.get(date) ?? []), task])
  }
  const title = new Intl.DateTimeFormat('ru', { timeZone: 'UTC', month: 'long', year: 'numeric' }).format(new Date(month + 'T00:00:00Z'))
  const labels = Array.from({ length: 7 }, (_, index) => weekdayOptions[(settings.weekStart + index) % 7].label)
  return <Flex vertical gap={12}>
    <Card size="small" styles={{ body: { padding: 0 } }}>
      <Flex className="tasks-calendar-toolbar" align="center" justify="space-between" gap={8} wrap>
        <Typography.Title level={4} style={{ margin: 0, textTransform: 'capitalize' }}>{title}</Typography.Title>
        <Flex gap={4}>
          <Button aria-label="Предыдущий месяц" icon={<ArrowLeftOutlined />} onClick={() => setMonth(addMonths(month, -1))} />
          <Button onClick={() => { setSelectedDay(today); setMonth(monthOf(today)) }}>Сегодня</Button>
          <Button aria-label="Следующий месяц" icon={<ArrowRightOutlined />} onClick={() => setMonth(addMonths(month, 1))} />
        </Flex>
      </Flex>
      <div className="tasks-calendar-grid">
        {labels.map(label => <div key={label} className="tasks-calendar-weekday">{label}</div>)}
        {Array.from({ length: daysBetween(first, last) + 1 }, (_, index) => {
          const date = addDays(first, index)
          const events = byDate.get(date) ?? []
          return <Drop key={date} move={{ day: date }} className={`tasks-day${date === day ? ' tasks-day-selected' : ''}${date.slice(0, 7) !== month.slice(0, 7) ? ' tasks-day-other' : ''}`}>
            <Flex align="center" justify="space-between">
              <Button size="small" type={date === today ? 'primary' : 'text'} aria-label={date} aria-pressed={date === day}
                onClick={() => {
                  setSelectedDay(date)
                  if (date.slice(0, 7) !== month.slice(0, 7)) setMonth(monthOf(date))
                }}>{Number(date.slice(-2))}</Button>
              {screens.md && <Button size="small" type="text" icon={<PlusOutlined />} aria-label={`Добавить задачу на ${date}`} onClick={() => add(date)} />}
            </Flex>
            {screens.md ? <>
              {events.slice(0, 3).map(task => <CalendarTask key={task.id} task={task} open={() => actions.open(task.id)} />)}
              {events.length > 3 && <Button size="small" type="link" onClick={() => setSelectedDay(date)}>Ещё {events.length - 3}</Button>}
            </> : events.length > 0 && <span className="tasks-day-count">{events.length}</span>}
          </Drop>
        })}
      </div>
    </Card>
    <Flex justify="space-between" align="center">
      <Typography.Text strong>{dateLabel(day + 'T12:00:00Z', 'UTC')}</Typography.Text>
      <Button type="link" icon={<PlusOutlined />} onClick={() => add(day)}>Задача на этот день</Button>
    </Flex>
    <Card size="small" styles={{ body: { padding: 0 } }}>
      {(byDate.get(day) ?? []).map(task => <TaskRow key={task.id} task={task} preferences={preferences} actions={actions} />)}
      {!byDate.get(day)?.length && <div className="tasks-calendar-toolbar"><Typography.Text type="secondary">Задач на этот день нет</Typography.Text></div>}
    </Card>
    {undated}
  </Flex>
}
