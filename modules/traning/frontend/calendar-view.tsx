import { useRef, useState } from 'react'
import { CalendarOutlined, CheckCircleFilled, ClockCircleOutlined, CloseCircleFilled,
  ControlOutlined, EllipsisOutlined, LeftOutlined, RightOutlined, PlayCircleFilled, ScheduleOutlined,
  StrikethroughOutlined, AimOutlined } from '@ant-design/icons'
import { Button, Card, Progress, Segmented, Typography } from 'antd'
import { addDays, localDate, startWeek } from '../calculations'
import type { Settings, Workout } from '../contracts'
import { photoUrl } from './exercise-library'
import { DragHandle } from './routine-controls'
import { Sport, WorkoutStatus, options, statusNames } from './shared'
import './calendar.css'

const modes = { day: 'День', week: 'Неделя', month: 'Месяц' }
const statusIcons = { planned: undefined, active: PlayCircleFilled, completed: CheckCircleFilled,
  missed: CloseCircleFilled, cancelled: StrikethroughOutlined }
const dateFormat = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('ru', { ...options, timeZone: 'UTC' })
const shortDay = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' })
const fullDay = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' })
const weekday = dateFormat({ weekday: 'short' })
const month = dateFormat({ month: 'long', year: 'numeric' })
export const readableDay = (date: string) => fullDay.format(new Date(date))
export const workoutTime = (row: Workout, prefs: Settings) => localDate(row.startsAt, prefs.timeZone, true).slice(11)

export function WeekSummary({ today, prefs, byDay }: {
  today: string; prefs: Settings; byDay: (day: string) => Workout[]
}) {
  const start = startWeek(today, prefs.monday)
  const rows = Array.from({ length: 7 }, (_, offset) => byDay(addDays(start, offset))).flat()
  const completed = rows.filter(row => row.status === 'completed')
  const planned = rows.filter(row => row.status !== 'cancelled' && (row.scheduled ?? row.status === 'planned')).length
  const seconds = completed.reduce((total, row) => total + row.elapsed, 0)
  const minutes = Math.floor(seconds / 60)
  const duration = minutes >= 60 ? Math.floor(minutes / 60) + ' ч ' + minutes % 60 + ' мин' :
    seconds > 0 && minutes === 0 ? '< 1 мин' : minutes + ' мин'
  const goal = prefs.weeklyGoal ? Math.round(completed.length * 100 / prefs.weeklyGoal) : undefined
  return <section className="training-week-summary" aria-label="Сводка недели">
    <Card size="small"><ScheduleOutlined className="training-ink-blue" />
      <div><strong>{planned}</strong><span>Запланировано за неделю</span></div>
    </Card>
    <Card size="small"><CheckCircleFilled className="training-ink-green" />
      <div><strong>{completed.length}</strong><span>Тренировок завершено</span></div>
    </Card>
    <Card size="small"><ClockCircleOutlined className="training-ink-blue" />
      <div><strong>{duration}</strong><span>Общее время за неделю</span></div>
    </Card>
    <Card size="small"><AimOutlined className="training-ink-purple" />
      <div><strong>{goal === undefined ? '—' : goal + '%'}</strong><span>Недельная цель{prefs.weeklyGoal ? ' · ' + prefs.weeklyGoal : ''}</span>
        {goal !== undefined && <Progress aria-label="Выполнение недельной цели" size="small" percent={Math.min(goal, 100)}
          strokeColor="var(--training-green)" showInfo={false} />}</div>
    </Card>
  </section>
}

export function CalendarGrid({ date, today, start, mode, days, byDay, navigate, selectDay, selectMode }: {
  date: string; today: string; start: string; mode: Settings['calendar']; days: string[]; byDay: (day: string) => Workout[];
  navigate: (step: number) => void; selectDay: (day: string) => void; selectMode: (mode: Settings['calendar']) => void
}) {
  const origin = useRef<{ x: number; y: number }>(undefined)
  const swipe = useRef(0)
  const range = mode === 'month' ? month.format(new Date(date)) : mode === 'day' ? readableDay(date) :
    shortDay.formatRange(new Date(start), new Date(days[6]))
  return <>
    <div className="training-calendar-heading">
      <Typography.Title level={2}><CalendarOutlined /> Календарь</Typography.Title>
      <div className="training-calendar-controls">
        <Segmented aria-label="Режим календаря" value={mode} options={options(modes)} onChange={selectMode} />
        <div className="training-period-arrows">
          <Button aria-label="Предыдущий период" icon={<LeftOutlined />} onClick={() => navigate(-1)} />
          <Button aria-label="Следующий период" icon={<RightOutlined />} onClick={() => navigate(1)} />
        </div>
      </div>
    </div>
    <div className="training-calendar-range">
      <strong aria-live="polite">{range}</strong>
      {date !== today && <Button type="text" onClick={() => selectDay(today)}>Сегодня</Button>}
    </div>
    <div className="training-calendar-days" data-mode={mode}
      onPointerDown={event => {
        if (mode === 'week' && event.pointerType === 'touch' && event.isPrimary)
          origin.current = { x: event.clientX, y: event.clientY }
      }}
      onPointerCancel={() => { origin.current = undefined }}
      onPointerUp={event => {
        const start = origin.current
        origin.current = undefined
        if (!start || event.pointerType !== 'touch' || !event.isPrimary) return
        const distance = event.clientX - start.x
        if (Math.abs(distance) >= 40 && Math.abs(distance) > Math.abs(event.clientY - start.y) * 1.4) {
          swipe.current = Date.now()
          navigate(distance < 0 ? 1 : -1)
        }
      }}
      onClickCapture={event => {
        if (event.detail && Date.now() - swipe.current < 350) {
          event.stopPropagation()
          swipe.current = 0
        }
      }}>
      {mode === 'month' && days.slice(0, 7).map(day => <span className="training-calendar-weekday" key={'heading-' + day}>
        {weekday.format(new Date(day))}
      </span>)}
      {days.map(day => {
        const rows = byDay(day)
        const statuses = [...new Set(rows.map(row => row.status))]
        const label = [readableDay(day), 'тренировок ' + rows.length, ...statuses.map(status => statusNames[status])].join(', ')
        return <div key={day} data-traning-drop={day} data-traning-scope="calendar">
          <Button type="text" aria-label={label} aria-pressed={day === date} aria-current={day === today ? 'date' : undefined}
            data-adjacent={mode === 'month' && day.slice(0, 7) !== date.slice(0, 7)} onClick={() => selectDay(day)}>
            {mode !== 'month' && <span className="training-calendar-weekday">{weekday.format(new Date(day))}</span>}
            <strong>{Number(day.slice(-2))}</strong>
            <span className="training-calendar-markers" aria-hidden="true">
              {(statuses.length ? statuses : ['empty'] as const).map(status => {
                const Icon = status === 'empty' ? undefined : statusIcons[status]
                return <i key={status} data-status={status}>{Icon && <Icon />}</i>
              })}
            </span>
          </Button>
        </div>
      })}
    </div>
  </>
}

export function WorkoutCard({ row, prefs, featured, details, primary, primaryLabel, finish, move, busy }: {
  row: Workout; prefs: Settings; featured?: boolean; details: () => void; primary?: () => void;
  primaryLabel?: string; finish?: () => void; move?: (target: string) => void; busy?: boolean
}) {
  const [failedImage, setFailedImage] = useState<string>()
  const image = row.items.map(({ exercise }) => exercise.image && photoUrl(exercise.image)).find(Boolean)
  const progress = row.results.filter(result => result.state === 'done' || result.state === 'skipped').length
  return <article className="training-workout" data-featured={featured || undefined} aria-label={row.name}>
    {featured && <div className="training-workout-image">{image && failedImage !== image
      ? <img src={image} alt="" onError={() => setFailedImage(image)} /> : <ControlOutlined />}</div>}
    <div className="training-workout-info">
      <div className="training-workout-meta"><WorkoutStatus row={row} /><Sport value={row.sport} /></div>
      <h3>{row.name}</h3>
      <div className="training-workout-meta"><ClockCircleOutlined /> <span>{workoutTime(row, prefs)} · {row.minutes} мин</span></div>
      {featured && <div className="training-workout-progress">
        <Progress aria-label="Прогресс активной тренировки" percent={row.items.length ? Math.round(100 * progress / row.items.length) : 0} showInfo={false} />
        <span>{progress} из {row.items.length} упр.</span>
      </div>}
    </div>
    <div className="training-workout-actions">
      <div className="training-workout-tools">
        {move && <DragHandle scope="calendar" label={'Перенести ' + row.name + ' перетаскиванием'} onDrop={move} />}
        <Button aria-label={row.name + ' — действия'} icon={<EllipsisOutlined />} onClick={details} />
      </div>
      {primary && <Button type="primary" aria-label={primaryLabel} icon={<PlayCircleFilled />}
        onClick={primary} loading={busy}>{primaryLabel}</Button>}
      {finish && <Button onClick={finish}>Завершить</Button>}
    </div>
  </article>
}
