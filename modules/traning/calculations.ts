import type { Measurement, Result, Workout } from './contracts'

const round = (value: number, digits = 0) => Number(value.toFixed(digits))
const activity = { low: 1.2, light: 1.375, medium: 1.55, high: 1.725, veryHigh: 1.9 }
const goals = { lose: 0.9, maintain: 1, gain: 1.1 }
export const formulas = {
  bmi: 'Вес (кг) ÷ рост² (м²)',
  bmr: 'Миффлин — Сан Жеор: 10 × кг + 6,25 × см − 5 × возраст + 5 или −161. Для взрослых.',
  tdee: 'BMR × коэффициент активности (1,2 / 1,375 / 1,55 / 1,725 / 1,9)',
  calories: 'TDEE × 0,9 / 1 / 1,1 для снижения / поддержания / набора',
  macros: '20% энергии из белка, 30% из жиров, 50% из углеводов. 4 / 9 / 4 ккал на грамм.',
  composition: 'Жировая масса = вес × доля жира. Безжировая = вес − жировая масса.',
  target: 'Изменение веса ÷ изменение от первого измерения до цели',
}

export function calculate(value: Measurement) {
  const { weight, height, fat, birth, day, sex, activity: level, goal } = value
  const age = birth ? Number(day.slice(0, 4)) - Number(birth.slice(0, 4)) - Number(day.slice(5) < birth.slice(5)) : undefined
  const bmi = weight && height ? round(weight / (height / 100) ** 2, 1) : null
  const bmr = weight && height && age !== undefined && age >= 18 && sex
    ? Math.max(0, 10 * weight + 6.25 * height - 5 * age + (sex === 'male' ? 5 : -161)) : null
  const tdee = bmr && level ? bmr * activity[level] : null
  const calories = tdee && goal ? round(tdee * goals[goal]) : null
  return {
    bmi, bmr: bmr ? round(bmr) : null, tdee: tdee ? round(tdee) : null, calories,
    protein: calories ? round(calories * 0.2 / 4) : null,
    lipids: calories ? round(calories * 0.3 / 9) : null,
    carbs: calories ? round(calories * 0.5 / 4) : null,
    fatMass: weight && fat ? round(weight * fat / 100, 1) : null,
    lean: weight && fat ? round(weight * (1 - fat / 100), 1) : null,
  }
}
export type Measured = Measurement & { calculated: ReturnType<typeof calculate> }

export function weightProgress(first?: number, current?: number, target?: number) {
  if (first === undefined || current === undefined || target === undefined) return null
  if (first === target) return current === target ? 100 : 0
  return Math.max(0, Math.min(100, round(100 * (current - first) / (target - first))))
}

const calendars = new Map<string, Intl.DateTimeFormat>()
export function localDate(value: string | Date, timeZone: string, withTime = false) {
  const key = timeZone + (withTime ? '/clock' : '/date')
  let formatter = calendars.get(key)
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hourCycle: 'h23',
      ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
    })
    calendars.set(key, formatter)
  }
  const parts = formatter.formatToParts(new Date(value))
  const part = (type: string) => parts.find(value => value.type === type)?.value
  return [part('year'), part('month'), part('day')].join('-') +
    (withTime ? ['T', part('hour'), ':', part('minute')].join('') : '')
}
export function fromLocal(value: string, timeZone: string) {
  const clock = Date.parse(value + 'Z')
  if (!Number.isFinite(clock)) throw new Error('Укажите дату и время')
  let candidate = clock
  for (let attempt = 0; attempt < 4; attempt++) {
    const seen = localDate(new Date(candidate), timeZone, true)
    if (seen === value) return new Date(candidate).toISOString()
    candidate += clock - Date.parse(seen + 'Z')
  }
  throw new Error('Время не существует в выбранном часовом поясе')
}
export function addDays(value: string, count: number) {
  const date = new Date(value.slice(0, 10) + 'T00:00Z')
  date.setUTCDate(date.getUTCDate() + count)
  return date.toISOString().slice(0, 10)
}
export function startWeek(value: string, monday: boolean) {
  const day = new Date(value + 'T00:00Z').getUTCDay()
  return addDays(value, -((day + (monday ? 6 : 0)) % 7))
}

export function resultMetrics(result: Result) {
  const { metrics } = result
  const sets = result.sets.filter(set => set.state === undefined || set.state === 'done')
  const setWeight = (set: Result['sets'][number]) => set.weight ?? (set.state === undefined ? metrics.weight ?? 0 : 0)
  const weight = sets.reduce((best, set) => Math.max(best, setWeight(set)),
    result.sets.some(set => set.state !== undefined) ? 0 : metrics.weight ?? 0)
  const reps = result.sets.length ? sets.reduce((total, set) => total + set.reps, 0) : metrics.reps ?? 0
  const volume = sets.reduce((total, set) => total + set.reps * setWeight(set), 0)
  const oneRm = sets.reduce((best, set) => set.reps > 0 && set.reps <= 10
    ? Math.max(best, setWeight(set) * (set.reps === 1 ? 1 : 1 + set.reps / 30)) : best, 0)
  const pace = metrics.pace ?? (metrics.distance && metrics.seconds ? metrics.seconds / metrics.distance : 0)
  return {
    weight, reps, volume, oneRm: round(oneRm, 1), sets: sets.length, pace,
    distance: metrics.distance ?? 0, seconds: metrics.seconds ?? 0, rounds: metrics.rounds ?? 0,
    speed: metrics.speed ?? (pace ? 3600 / pace : 0), intensity: metrics.intensity ?? 0,
    active: (metrics.rounds ?? 0) * (metrics.roundSeconds ?? 0),
  }
}
export function history(workouts: Workout[]) {
  return workouts.filter(workout => workout.status === 'completed').flatMap(workout => {
    const items = new Map(workout.items.map(item => [item.id, item]))
    return workout.results.flatMap(result => {
      const item = items.get(result.itemId)
      return item && (result.state === 'done' || result.sets.some(set => set.state === 'done'))
        ? [{ workout, item, result, values: resultMetrics(result) }] : []
    })
  }).sort((a, b) => Date.parse(b.workout.startsAt) - Date.parse(a.workout.startsAt))
}
export function records(workout: Workout, earlier: Workout[]) {
  const past = history(earlier.filter(row => row.id !== workout.id && Date.parse(row.startsAt) < Date.parse(workout.startsAt)))
  const best = new Map<string, number>()
  const labels = new Map<string, string>()
  for (const { item, values } of history([workout])) {
    const related = past.filter(row => row.item.exercise.id === item.exercise.id)
    for (const key of ['weight', 'distance', 'pace', 'rounds', 'reps'] as const) {
      const recordKey = item.exercise.id + key
      const compares = (value: number) => key === 'pace' ? value <= values[key] : value >= values[key]
      if (!values[key] || related.some(value => value.values[key] > 0 && compares(value.values[key])) ||
          (best.has(recordKey) && compares(best.get(recordKey)!))) continue
      best.set(recordKey, values[key])
      const unit = { weight: 'кг', distance: 'км', pace: 'с/км', rounds: 'раундов', reps: 'повт.' }[key]
      labels.set(recordKey, item.exercise.name.slice(0, 120) + ' · ' + round(values[key], 1) + ' ' + unit)
    }
  }
  return [...labels.values()]
}
