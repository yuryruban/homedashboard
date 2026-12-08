import { useState } from 'react'
import { history } from '../calculations'
import type { Entry, Exercise, Plan, Template, Workout } from '../contracts'
import { muscleGroup } from '../classification'
export { muscles, muscleName, quickMuscles } from '../classification'

export function useStored<T>(key: string, fallback: T) {
  const [value, setValue] = useState<T>(() => {
    try { return JSON.parse(localStorage.getItem(key) ?? 'null') ?? fallback } catch { return fallback }
  })
  return [value, (next: T) => {
    setValue(next)
    try { localStorage.setItem(key, JSON.stringify(next)) } catch { /* storage may be unavailable */ }
  }] as const
}

export const normal = (text: string) => text.toLocaleLowerCase('ru').replace(/ё/g, 'е').trim()

export function summarize(items: Entry[]) {
  let sets = 0
  let reps = 0
  let seconds = 0
  const load = new Map<string, number>()
  for (const { exercise, plan } of items) {
    const primary = [...new Set(exercise.primary.map(muscleGroup))]
    for (const muscle of primary) load.set(muscle, (load.get(muscle) ?? 0) + (plan.sets ?? 0) / (primary.length || 1))
    sets += plan.sets ?? 0
    reps += (plan.sets ?? 0) * (plan.reps ?? 0)
    seconds += plan.seconds ?? (plan.rounds !== undefined
      ? plan.rounds * (plan.roundSeconds ?? 0) + Math.max(0, plan.rounds - 1) * (plan.restSeconds ?? 0)
      : (plan.sets ?? 0) * (plan.reps ?? 0) * 3 + Math.max(0, (plan.sets ?? 0) - 1) * (plan.restSeconds ?? 0))
  }
  return { sets, reps, minutes: Math.ceil(seconds / 60), load: [...load].sort((a, b) => b[1] - a[1]) }
}
export function recentPlans(workouts: Workout[]) {
  const plans = new Map<string, Plan>()
  for (const { item, result } of history(workouts)) {
    if (plans.has(item.exercise.id)) continue
    const last = result.sets.at(-1)
    plans.set(item.exercise.id, { ...result.metrics, ...(last ? {
      weight: result.metrics.weight ?? last.weight, sets: result.sets.length, reps: last.reps,
    } : {}) })
  }
  return plans
}
export function templateUsage(workouts: Workout[]) {
  const result = new Map<string, { count: number; last: string }>()
  for (const workout of workouts) {
    if (!workout.templateId) continue
    const used = result.get(workout.templateId)
    const date = workout.templateUsedAt ?? workout.startsAt
    result.set(workout.templateId, { count: (used?.count ?? 0) + 1, last: used && Date.parse(used.last) > Date.parse(date) ? used.last : date })
  }
  return result
}
export function copyTemplate(value: Template): Template {
  return { ...value, id: crypto.randomUUID(), name: value.name.slice(0, 150) + ' (копия)',
    pinRank: null, favorite: false, createdAt: undefined, archived: false,
    items: value.items.map(item => ({ ...item, id: crypto.randomUUID() })) }
}
export function fromTemplate(value: Template): Workout {
  const { name, sport, minutes, items, description, note } = value
  const now = new Date()
  return { id: crypto.randomUUID(), templateId: value.id, name, sport, minutes, description, note,
    items: items.map(item => ({ ...item, id: crypto.randomUUID() })),
    startsAt: now.toISOString(), endsAt: new Date(+now + minutes * 60_000).toISOString(),
    status: 'active', revision: 0, elapsed: 0, runningSince: now.toISOString(), templateUsedAt: now.toISOString(), results: [], feeling: '' }
}
