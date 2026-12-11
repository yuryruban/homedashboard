import { z } from 'zod'

export const calendarRange = z.strictObject({ from: z.iso.date(), to: z.iso.date() })
  .refine(({ from, to }) => from <= to && Date.parse(to) - Date.parse(from) <= 62 * 86_400_000)
export type CalendarRange = z.infer<typeof calendarRange>

export function calendarDay(value: string | Date, timeZone: string) {
  return new Intl.DateTimeFormat('sv-SE', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(value))
}
export function calendarClock(value: string | Date, timeZone: string) {
  return new Intl.DateTimeFormat('ru', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(value))
}
