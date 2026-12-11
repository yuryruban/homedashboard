import type { calendarModes } from '../../../packages/sdk/system'

export type CalendarMode = typeof calendarModes[number]
export const parseDay = (day: string) => new Date(day + 'T00:00:00Z')
export function shiftDay(day: string, count: number) {
  const date = parseDay(day)
  date.setUTCDate(date.getUTCDate() + count)
  return date.toISOString().slice(0, 10)
}
export function shiftPeriod(day: string, mode: CalendarMode, step: number) {
  if (mode !== 'month') return shiftDay(day, step * (mode === 'week' ? 7 : 1))
  const date = parseDay(day)
  const end = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + step + 1, 0)).getUTCDate()
  date.setUTCMonth(date.getUTCMonth() + step, Math.min(date.getUTCDate(), end))
  return date.toISOString().slice(0, 10)
}
export const weekStart = (day: string) => shiftDay(day, -((parseDay(day).getUTCDay() + 6) % 7))
export function visibleDays(day: string, mode: CalendarMode) {
  const start = weekStart(mode === 'month' ? day.slice(0, 7) + '-01' : day)
  const end = mode === 'month' ? shiftPeriod(day.slice(0, 7) + '-01', 'month', 1) : undefined
  const count = end ? Math.max(35, Math.ceil((Date.parse(end) - Date.parse(start)) / (7 * 86_400_000)) * 7) : 7
  return Array.from({ length: count }, (_, index) => shiftDay(start, index))
}
export const formatDay = (day: string, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('ru', { ...options, timeZone: 'UTC' }).format(parseDay(day))
export function periodTitle(date: string, days: string[], mode: CalendarMode) {
  if (mode === 'month') return formatDay(date, { month: 'long', year: 'numeric' })
  if (mode === 'day') return formatDay(date, { day: 'numeric', month: 'long' })
  const last = days[days.length - 1]
  return formatDay(days[0], days[0].slice(0, 7) === last.slice(0, 7) ? { day: 'numeric' } : { day: 'numeric', month: 'short' })
    + ' – ' + formatDay(last, { day: 'numeric', month: 'long' })
}
