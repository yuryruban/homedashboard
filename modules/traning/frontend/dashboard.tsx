import { calendarClock, calendarDay } from '../../../packages/sdk/calendar'
import type { DashboardEvent, DashboardExtension, DashboardFormProps } from '../../../packages/ui/runtime'
import type { Workout, WorkoutCalendarRow } from '../contracts'
import type { Saved } from './calendar'
import { QuickStart } from './quick-start'
import { request, root, sportNames, statusNames, useData } from './shared'
import { startPlanned } from './workout-session'

const route = (id: string) => '/' + root + 'calendar?workout=' + id
function CreateWorkout({ date, close, navigate }: DashboardFormProps) {
  const workouts = useData<Workout[]>('workouts')
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  return <QuickStart initial="template" action={date === calendarDay(new Date(), timeZone) ? 'active' : 'planned'}
    chooseWhen date={date} timeZone={timeZone} workouts={workouts.data ?? []} close={close} open={id => navigate(route(id))} />
}

export const trainingDashboard: DashboardExtension = {
  color: '#30b97d',
  order: 20,
  quick: { label: 'Тренировка', Form: CreateWorkout },
  commands: {
    start: { label: 'Начать тренировку', icon: 'play', async run(runtime, event) {
      const current = await runtime.request<Workout>(root + 'workouts/' + event.id)
      if (current.status === 'planned' || current.status === 'missed') {
        await request<Saved>(runtime, 'workouts', 'PUT', startPlanned(current))
      }
      return route(event.id)
    } },
  },
  async load(runtime, { from, to, today, timeZone }) {
    const rows = await runtime.request<WorkoutCalendarRow[]>(root + 'calendar?' + new URLSearchParams({ from, to, today, zone: timeZone }))
    const event = (workout: WorkoutCalendarRow): DashboardEvent => ({
      id: workout.id, date: calendarDay(workout.startsAt, timeZone), time: calendarClock(workout.startsAt, timeZone),
      title: workout.name, detail: [sportNames[workout.sport], workout.minutes ? workout.minutes + ' мин' : '',
        statusNames[workout.status], workout.seriesId ? 'Серия' : ''].filter(Boolean).join(' · '),
      completed: workout.status === 'completed', route: route(workout.id),
      openWithPrimary: true,
      primary: workout.status === 'planned' || workout.status === 'missed' ? 'start' : undefined,
    })
    const events = rows.map(event)
    const planned = rows.filter(workout => calendarDay(workout.startsAt, timeZone) === today &&
      (workout.scheduled || workout.status === 'planned' || workout.status === 'missed' || workout.seriesId))
    const done = rows.filter(workout => workout.status === 'completed' && calendarDay(workout.finishedAt ?? workout.endsAt, timeZone) === today).length
    return {
      events: events.filter(item => item.date >= from && item.date <= to),
      attention: rows.flatMap((row, i) => events[i].date < today && ['planned', 'missed', 'active'].includes(row.status) ? [events[i]] : []),
      progress: [{ label: 'Завершено тренировок', done }],
      plan: { done: planned.filter(row => row.status === 'completed').length, total: planned.length },
    }
  },
}
