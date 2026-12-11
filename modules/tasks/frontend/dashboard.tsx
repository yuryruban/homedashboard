import { Button, Form, Input } from 'antd'
import { calendarClock, calendarDay } from '../../../packages/sdk/calendar'
import { DashboardDialog } from '../../../packages/ui/DashboardDialog'
import { Failure, Loading } from '../../../packages/ui'
import type { DashboardCommandProps, DashboardEvent, DashboardExtension, DashboardFormProps, Runtime } from '../../../packages/ui/runtime'
import type { ForecastTask, Preferences, Task, TaskPage } from '../contracts'
import { terminal } from '../constants'
import { addDays } from '../dates'
import { endpoint, taskPath, usePreferences, useTaskMutation } from './api'
import { QuickAdd } from './widgets'

async function list(runtime: Runtime, query: string) {
  const tasks: Task[] = []
  for (let offset = 0; ; offset += 100) {
    const page = await runtime.request<TaskPage>(`${endpoint}?limit=100&offset=${offset}&${query}`)
    tasks.push(...page.tasks)
    if (!page.more) return tasks
  }
}
const entity = (event: DashboardEvent) => event.id.split(':')[0]
const openTask = (id: string) => taskPath + '?task=' + id

function CreateTask({ date, close }: DashboardFormProps) {
  const prefs = usePreferences()
  return <DashboardDialog title="Новая задача" close={close}>
    {prefs.error ? <Failure error={prefs.error} retry={() => void prefs.refetch()} /> : !prefs.data ? <Loading />
      : <QuickAdd focus schedule={{ date, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone, dateOnlyZone: prefs.data.timeZone }}
        onSaved={close} />}
  </DashboardDialog>
}

function MoveTask({ event, close }: DashboardCommandProps) {
  const mutation = useTaskMutation()
  return <DashboardDialog title="Перенести задачу" close={close} busy={mutation.isPending}>
    <Form layout="vertical" initialValues={{ date: event.date }} onFinish={({ date }) =>
      mutation.mutate({ kind: 'move', id: entity(event), input: {
        day: date, anchor: event.id.endsWith(':start') ? 'start' : 'due', zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      } }, { onSuccess: close })}>
      <Form.Item label="Новая дата" name="date" rules={[{ required: true, message: 'Выберите дату' }]}><Input type="date" /></Form.Item>
      <Button block type="primary" htmlType="submit" loading={mutation.isPending}>Перенести</Button>
    </Form>
  </DashboardDialog>
}

export const tasksDashboard: DashboardExtension = {
  color: '#438df4',
  order: 10,
  quick: { label: 'Новая задача', Form: CreateTask },
  commands: {
    complete: { label: 'Завершить задачу', icon: 'check', run: async (runtime, event) => {
      await runtime.request(`${endpoint}/${entity(event)}/complete`, 'PUT')
    } },
    move: { label: 'Перенести задачу', icon: 'move', Form: MoveTask },
  },
  async load(runtime, { from, to, today, timeZone }) {
    const bounds = (start: string, end: string) => `from=${addDays(start, -2)}&to=${addDays(end, 2)}`
    const [prefs, scheduled, overdue, daily, completed, reminders, dailyReminders, forecast] = await Promise.all([
      runtime.request<Preferences>(endpoint + '/preferences'),
      list(runtime, bounds(from, to) + '&includeCompleted=true'),
      list(runtime, 'view=overdue'),
      today >= from && today <= to ? Promise.resolve<Task[] | null>(null) : list(runtime, bounds(today, today) + '&includeCompleted=true'),
      list(runtime, 'view=completed&completedFrom=' + addDays(today, -2)),
      runtime.request<Reminder[]>(endpoint + '/calendar-reminders?' + bounds(from, to)),
      today >= from && today <= to ? Promise.resolve<Reminder[] | null>(null)
        : runtime.request<Reminder[]>(endpoint + '/calendar-reminders?' + bounds(today, today)),
      runtime.request<ForecastTask[]>(endpoint + '/forecast?' + bounds(from, to)),
    ])
    const taskEvents = (task: Task): DashboardEvent[] => {
      const ended = terminal(task.statusId)
      const occurrences = task.startAt === task.dueAt ? [['due', task.dueAt]] : [['start', task.startAt], ['due', task.dueAt]]
      return occurrences.flatMap(([kind, at]) => at ? [{
        id: task.id + ':' + kind, date: calendarDay(at, task.allDay ? prefs.timeZone : timeZone),
        time: task.allDay ? undefined : calendarClock(at, timeZone),
        title: task.title, detail: [kind === 'start' ? 'Запланирована' : 'Срок', task.recurrence && (task.recurrence.habit ? 'Привычка' : 'Повтор'),
          ended && (task.completedAt ? 'Выполнена' : 'Отменена')].filter(Boolean).join(' · '),
        completed: ended, route: openTask(task.id), primary: ended ? undefined : 'complete',
        commands: ended ? [] : ['move'],
      }] : [])
    }
    const reminderEvent = (reminder: Reminder): DashboardEvent => ({
      id: reminder.taskId + ':reminder:' + reminder.id, date: calendarDay(reminder.dueAt, timeZone),
      time: calendarClock(reminder.dueAt, timeZone), title: reminder.task.title,
      detail: 'Напоминание', route: openTask(reminder.taskId), primary: 'complete',
    })
    const forecastEvents = forecast.flatMap(task =>
      Array.from(new Set([task.startAt, task.dueAt])).flatMap(at => at ? [{
        id: task.id + ':forecast:' + task.occurrence + ':' + at, title: task.title, route: openTask(task.id),
        date: calendarDay(at, task.allDay ? prefs.timeZone : timeZone), time: task.allDay ? undefined : calendarClock(at, timeZone),
        detail: task.habit ? 'Привычка · будущий повтор' : 'Будущий повтор',
      }] : []))
    const todaysTasks = (daily ?? scheduled).filter(task => task.statusId !== 'cancelled' && taskEvents(task).some(event => event.date === today))
    const dueToday = todaysTasks.flatMap(task => {
      const dated = taskEvents(task).filter(event => event.date === today && !event.completed)
      const next = dated.find(event => event.id.endsWith(':due')) ?? dated[0]
      return next ? [next] : []
    })
    const pastDue = overdue.flatMap(task => taskEvents(task)
      .filter(event => event.id.endsWith(':due') && (!task.allDay || event.date < today))
      .map(event => ({ ...event, detail: 'Просрочена' })))
    const attention = new Map([...dueToday, ...pastDue].map(event => [entity(event), event]))
    const finished = todaysTasks.filter(task => task.completedAt).length
    return {
      events: [...scheduled.flatMap(taskEvents), ...forecastEvents, ...reminders.map(reminderEvent)].filter(event => event.date >= from && event.date <= to),
      attention: [...attention.values(), ...(dailyReminders ?? reminders).filter(reminder => !reminder.readAt)
        .map(reminderEvent).filter(event => event.date === today)],
      progress: [{ label: 'Выполнено задач', done: completed.filter(task => task.completedAt && calendarDay(task.completedAt, timeZone) === today).length }],
      plan: { done: finished, total: todaysTasks.length },
    }
  },
}

interface Reminder { id: string; taskId: string; dueAt: string; readAt: string | null; task: { title: string } }
