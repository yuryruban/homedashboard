import { useRef } from 'react'
import { CalendarOutlined, LeftOutlined, RightOutlined } from '@ant-design/icons'
import { Button, Segmented } from 'antd'
import { formatDay, periodTitle } from './overview-dates'
import type { CalendarMode } from './overview-dates'
import type { DashboardEvent } from '../../../packages/ui/runtime'
import type { Source } from './overview-runtime'

export type CalendarItem = DashboardEvent & { source: Source; color: string; key: string }
export const modeOptions = [
  { value: 'day', label: 'День' }, { value: 'week', label: 'Неделя' }, { value: 'month', label: 'Месяц' },
] satisfies { value: CalendarMode; label: string }[]

export function Calendar({ mode, modeChange, modePending, date, today, now, days, byDay, change, move, home, open, children }: {
  mode: CalendarMode; modeChange(mode: CalendarMode): void; modePending: boolean
  date: string; today: string; now: string; days: string[]; byDay: Map<string, CalendarItem[]>
  change(date: string): void; move(step: number): void; home(): void; open(event: CalendarItem): void; children: React.ReactNode
}) {
  const touch = useRef<{ x: number; y: number } | undefined>(undefined)
  const month = mode === 'month'
  const name = (day: string) => formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' })
  return <section className="overview-panel overview-calendar" id="calendar" aria-label="Календарь">
    <div className="overview-calendar-top">
      <h2><CalendarOutlined aria-hidden /> Календарь</h2>
      <Button onClick={home}>Сегодня</Button>
    </div>
    <Segmented<CalendarMode> aria-label="Режим календаря" className="overview-modes" block
      value={mode} onChange={modeChange} options={modeOptions} disabled={modePending} />
    <div className="overview-period">
      <Button type="text" icon={<LeftOutlined />} aria-label="Предыдущий период" onClick={() => move(-1)} />
      <strong aria-live="polite">{periodTitle(date, days, mode)}</strong>
      <Button type="text" icon={<RightOutlined />} aria-label="Следующий период" onClick={() => move(1)} />
    </div>
    <div className="overview-swipe" onTouchStart={event => {
      const point = event.touches[0]
      touch.current = event.touches.length === 1 ? { x: point.clientX, y: point.clientY } : undefined
    }} onTouchCancel={() => { touch.current = undefined }} onTouchEnd={event => {
      if (!touch.current) return
      const point = event.changedTouches[0]
      const dx = point.clientX - touch.current.x
      const dy = point.clientY - touch.current.y
      touch.current = undefined
      if (Math.abs(dx) > 52 && Math.abs(dx) > Math.abs(dy) * 1.5) move(dx < 0 ? 1 : -1)
    }}>
      <div className={'overview-days' + (month ? ' overview-month' : '') + (mode === 'week' ? ' overview-week-days' : '')}>
        {month && days.slice(0, 7).map(day => <span key={day} className="overview-day-label">{formatDay(day, { weekday: 'short' })}</span>)}
        {days.map(day => {
          const events = byDay.get(day) ?? []
          const dots = Array.from(new Map(events.map(event => [event.source.key, event.color])).values())
          return <button key={day} type="button" className="overview-date"
            aria-label={name(day) + (events.length ? ', событий ' + events.length : '')}
            aria-current={day === today ? 'date' : undefined} aria-pressed={day === date}
            data-adjacent={month && day.slice(0, 7) !== date.slice(0, 7) || undefined}
            onClick={() => change(day)}>
            {!month && <span className="overview-day-label">{formatDay(day, { weekday: 'short' })}</span>}
            <strong>{Number(day.slice(-2))}</strong>
            <span className="overview-dots" aria-hidden>{dots.map((color, i) => <i key={i} style={{ backgroundColor: color }} />)}</span>
            {month && <span className="overview-month-events">
              {events.slice(0, 2).map(event => <span key={event.key} style={{ borderColor: event.color }}>{event.title}</span>)}
              {events.length > 2 && <small>+{events.length - 2}</small>}
            </span>}
          </button>
        })}
      </div>
      {mode === 'week' && <WeekGrid date={date} today={today} now={now} days={days} byDay={byDay} change={change} open={open} />}
    </div>
    {children}
  </section>
}

function WeekGrid({ date, today, now, days, byDay, change, open }: {
  date: string; today: string; now: string; days: string[]; byDay: Map<string, CalendarItem[]>
  change(date: string): void; open(event: CalendarItem): void
}) {
  const hours = days.flatMap(day => (byDay.get(day) ?? []).flatMap(event => event.time ? [Number(event.time.slice(0, 2))] : []))
  const first = Math.min(8, ...hours)
  const last = Math.max(20, ...hours)
  const slots = [null, ...Array.from({ length: last - first + 1 }, (_, index) => String(first + index).padStart(2, '0'))]
  return <div className="overview-week-grid" aria-label="Расписание недели">
    <div className="overview-week-head">
      <span />
      {days.map(day => <button type="button" key={day} aria-label={formatDay(day, { weekday: 'long', day: 'numeric', month: 'long' })}
        aria-pressed={day === date} aria-current={day === today ? 'date' : undefined} onClick={() => change(day)}>
        {formatDay(day, { weekday: 'short' })} <strong>{Number(day.slice(-2))}</strong>
      </button>)}
    </div>
    {slots.map(slot => <div key={slot ?? 'all'} className="overview-week-row">
      <span className="overview-week-hour">{slot ? slot + ':00' : 'Весь день'}</span>
      {days.map(day => {
        const events = (byDay.get(day) ?? []).filter(event => (event.time?.slice(0, 2) ?? null) === slot)
        return <div key={day} className="overview-week-cell" data-selected={day === date || undefined}>
          {day === today && slot === now.slice(0, 2) && <span className="overview-week-now" title={'Сейчас ' + now}
            style={{ top: Number(now.slice(3)) / 60 * 100 + '%' }} />}
          {events.map(event => <button type="button" key={event.key} title={event.title} className="overview-week-event"
            style={{ '--event-color': event.color } as React.CSSProperties}
            onClick={() => { change(day); open(event) }}><small>{event.time}</small><span>{event.title}</span></button>)}
        </div>
      })}
    </div>)}
  </div>
}
