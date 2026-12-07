import type { RecurrenceRule } from './contracts'

const dayMs = 86400000
const formatters = new Map<string, Intl.DateTimeFormat>()

function localClock(date: Date, zone: string) {
  let formatter = formatters.get(zone)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('sv-SE', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    })
    formatters.set(zone, formatter)
  }
  return formatter.format(date).replace(' ', 'T')
}

export function localDateTime(value: string | Date, zone: string) {
  return localClock(new Date(value), zone)
}

export function localDay(value: string | Date, zone: string) {
  return localDateTime(value, zone).slice(0, 10)
}

export function fromLocal(value: string, zone: string) {
  const canonical = value.length === 10 ? value + 'T00:00:00' : value.length === 16 ? value + ':00' : value
  const wall = new Date(canonical + 'Z').getTime()
  // Sample the offsets on both sides of a clock change. Pick the earlier instant
  // in an overlap and move forward by the change when the time does not exist.
  const offsets = new Set([-1, 0, 1].map(day => {
    const sample = wall + day * dayMs
    return Date.parse(localClock(new Date(sample), zone) + 'Z') - sample
  }))
  const candidates = [...offsets].map(offset => new Date(wall - offset)).sort((a, b) => a.getTime() - b.getTime())
  return candidates.find(date => localClock(date, zone) === canonical) ??
    candidates.find(date => localClock(date, zone) > canonical) ?? candidates[0]
}

function utcDay(day: string) { return new Date(day + 'T00:00:00Z') }
export function addDays(day: string, amount: number) {
  return new Date(utcDay(day).getTime() + dayMs * amount).toISOString().slice(0, 10)
}
export function daysBetween(from: string, to: string) { return (utcDay(to).getTime() - utcDay(from).getTime()) / dayMs }
export function weekday(day: string) { return utcDay(day).getUTCDay() }
export function weekOf(day: string, first: number) { return addDays(day, -((weekday(day) + 7 - first) % 7)) }
export function monthOf(day: string) { return day.slice(0, 7) + '-01' }

export function addMonths(day: string, amount: number, preferredDay = utcDay(day).getUTCDate()) {
  const date = utcDay(monthOf(day))
  date.setUTCMonth(date.getUTCMonth() + amount + 1, 0)
  date.setUTCDate(Math.min(date.getUTCDate(), preferredDay))
  return date.toISOString().slice(0, 10)
}

export function shiftToDay(value: Date, day: string, zone: string) {
  return fromLocal(day + localDateTime(value, zone).slice(10), zone)
}

export function shiftLocal(value: Date | null, from: Date, to: Date, zone: string) {
  if (!value) return null
  if (value.getTime() === from.getTime()) return to
  const delta = daysBetween(localDay(from, zone), localDay(to, zone))
  return shiftToDay(value, addDays(localDay(value, zone), delta), zone)
}

export function nextOccurrence(rule: RecurrenceRule, after: Date, anchor: Date, zone: string) {
  const day = localDay(after, zone)
  const origin = localDay(anchor, zone)
  const clock = localDateTime(anchor, zone).slice(10)
  const at = (candidate: string) => fromLocal(candidate + clock, zone)
  if (rule.frequency === 'daily') return at(addDays(day, 1))
  if (rule.frequency === 'weekly') return at(addDays(day, 7))
  if (rule.frequency === 'workdays') {
    let candidate = addDays(day, 1)
    while (weekday(candidate) === 0 || weekday(candidate) === 6) candidate = addDays(candidate, 1)
    return at(candidate)
  }
  if (rule.frequency === 'monthly' || rule.frequency === 'yearly') {
    return at(addMonths(day, rule.frequency === 'monthly' ? 1 : 12, utcDay(origin).getUTCDate()))
  }
  if (rule.unit === 'months' || rule.unit === 'years') {
    return at(addMonths(day, rule.interval * (rule.unit === 'years' ? 12 : 1), utcDay(origin).getUTCDate()))
  }
  if (!rule.weekdays.length) return at(addDays(day, rule.interval * (rule.unit === 'weeks' ? 7 : 1)))
  if (rule.unit === 'days') {
    let candidate = addDays(day, rule.interval)
    while (!rule.weekdays.includes(weekday(candidate))) candidate = addDays(candidate, 1)
    return at(candidate)
  }
  const currentWeek = weekOf(day, 1)
  const remaining = rule.weekdays.map(value => addDays(currentWeek, (value + 6) % 7)).sort()
  return at(remaining.find(candidate => candidate > day) ?? addDays(remaining[0], rule.interval * 7))
}
