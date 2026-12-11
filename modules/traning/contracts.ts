import { z } from 'zod'
import type { EventContract } from '../../packages/sdk'

export const id = 'traning'
export const sports = ['strength', 'run', 'boxing', 'functional', 'cardio', 'warmup', 'mobility', 'other'] as const
export const statuses = ['planned', 'active', 'completed', 'missed', 'cancelled'] as const
export const kinds = ['compound', 'isolation', 'endurance', 'skill', 'stretch'] as const
export const difficulties = ['easy', 'medium', 'hard', 'expert'] as const
export const metrics = ['weight', 'reps', 'seconds', 'distance', 'rounds', 'pace', 'speed', 'intervals', 'pulse', 'intensity', 'roundSeconds', 'restSeconds'] as const
export type Metric = typeof metrics[number]
const positive = z.number().positive()
const integer = z.number().int().nonnegative().max(2_147_483_647)
const text = z.string().trim()
const title = text.min(1).max(160)
const note = text.max(5000)
const uri = z.url({ protocol: /^https$/ })
export const instant = z.iso.datetime({ offset: true })
export const identifier = z.uuid()
export const day = z.iso.date()
const youtube = z.string().regex(/^[\w-]{11}$/)
const labels = z.array(text.min(1).max(80))
export const exerciseImage = z.union([uri, z.string().regex(/^\/traning-media\/[a-z0-9-]+\.(jpg|webp)$/),
  z.string().max(180_000).regex(/^data:image\/(jpeg|png|webp);base64,[a-z0-9+/]+={0,2}$/i)])
export const exercisePreferences = z.strictObject({ favorite: z.boolean().optional(), archived: z.boolean().optional(),
  pinRank: integer.nullable().optional(), category: text.max(80).nullable().optional(), primary: labels.optional() })
export const zone = z.string().refine(value => {
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return true } catch { return false }
}, 'Неизвестный часовой пояс')
export const exercise = z.strictObject({
  id: identifier, name: title, description: note, benefit: note, technique: note, mistakes: note,
  image: exerciseImage.optional(), gallery: z.array(exerciseImage).max(4).optional(), muscleImage: exerciseImage.optional(),
  imageRemoved: z.boolean().optional(), primaryCustomized: z.boolean().optional(),
  createdAt: instant.optional(), pinRank: integer.nullable().optional(),
  aliases: labels.optional(), tags: labels.optional(), category: text.max(80).nullable().optional(),
  setup: note.optional(), breathing: note.optional(), loadKind: z.enum(['weight', 'bodyweight', 'static']).optional(),
  imageSource: uri.optional(), credit: text.max(300).optional(), video: youtube.optional(),
  source: uri.optional(), kind: z.enum(kinds), primary: labels, secondary: labels,
  difficulty: z.enum(difficulties), growth: z.number().int().min(1).max(5).optional(), sport: z.enum(sports),
  equipment: labels, suggestedSets: integer.optional(), suggestedReps: integer.optional(),
  restSeconds: integer.optional(), metrics: z.array(z.enum(metrics)).min(1),
  favorite: z.boolean().default(false), archived: z.boolean().default(false),
})
export const plan = z.strictObject({
  weight: z.number().nonnegative().max(5000).optional(), reps: integer.optional(), seconds: integer.optional(),
  distance: positive.max(100000).optional(), rounds: integer.optional(), pace: positive.max(86400).optional(), speed: positive.max(1000).optional(),
  intervals: integer.optional(), pulse: integer.min(20).max(300).optional(), intensity: integer.min(1).max(10).optional(),
  roundSeconds: integer.optional(), restSeconds: integer.optional(), sets: integer.optional(),
})
export const entry = z.strictObject({ id: identifier, exercise, plan, note })
const timestamp = z.number().int().nonnegative()
const set = z.strictObject({
  reps: integer, weight: plan.shape.weight, id: identifier.optional(),
  state: z.enum(['pending', 'done', 'skipped']).optional(), restSeconds: integer.optional(),
})
export const result = z.strictObject({
  itemId: identifier, state: z.enum(['pending', 'done', 'skipped']), metrics: plan, sets: z.array(set), note,
  workingWeight: plan.shape.weight.nullable().optional(),
  plannedSets: integer.optional(), plannedReps: integer.optional(),
})
const unique = (ids: string[]) => new Set(ids).size === ids.length
const routine = z.strictObject({
  id: identifier, name: title, sport: z.enum(sports), description: note, note,
  minutes: integer.min(1).max(1440), items: z.array(entry),
})
export const templatePreferences = z.strictObject({ archived: z.boolean(), favorite: z.boolean().optional(), pinRank: integer.nullable().optional() })
export const template = routine.extend(templatePreferences.shape).extend({ createdAt: instant.optional() })
  .refine(value => unique(value.items.map(item => item.id)), 'Повторяется идентификатор упражнения')
export const workout = routine.extend({
  startsAt: instant, endsAt: instant, status: z.enum(statuses), revision: integer, scheduled: z.boolean().optional(),
  writeToken: identifier.optional(), templateId: identifier.optional(), templateUsedAt: instant.optional(),
  quickStart: z.enum(['new', 'template']).optional(),
  seriesId: identifier.optional(),
  results: z.array(result), elapsed: integer, runningSince: instant.optional(),
  finishedAt: instant.optional(), intensity: integer.min(1).max(10).optional(), feeling: note,
  session: z.strictObject({
    focusId: identifier.nullable().optional(), autoRest: z.boolean().optional(), sound: z.boolean().optional(),
    timer: z.strictObject({
      kind: z.enum(['rest', 'round']), itemId: identifier.optional(), duration: integer.min(1),
      countdown: z.discriminatedUnion('state', [
        z.strictObject({ state: z.literal('running'), end: timestamp }),
        z.strictObject({ state: z.literal('paused'), remaining: timestamp }),
      ]),
    }).optional(),
    rest: z.strictObject({ itemId: identifier, setId: identifier, started: timestamp }).optional(),
  }).optional(),
}).superRefine((value, ctx) => {
  if (+new Date(value.endsAt) <= +new Date(value.startsAt))
    ctx.addIssue({ code: 'custom', path: ['endsAt'], message: 'Окончание должно быть позже начала' })
  const ids = new Set(value.items.map(item => item.id))
  if (ids.size !== value.items.length || !unique(value.results.map(item => item.itemId)) ||
      value.results.some(item => !ids.has(item.itemId)))
    ctx.addIssue({ code: 'custom', path: ['results'], message: 'Результаты должны соответствовать упражнениям' })
  if ((value.status === 'completed') !== !!value.finishedAt || (value.runningSince && value.status !== 'active'))
    ctx.addIssue({ code: 'custom', path: ['status'], message: 'Статус не соответствует времени выполнения' })
})
export const measurement = z.strictObject({
  id: identifier, day, birth: day.optional(), sex: z.enum(['female', 'male']).optional(),
  weight: positive.max(700).optional(), height: positive.max(300).optional(),
  fat: positive.lt(100).optional(), muscle: positive.max(700).optional(),
  waist: positive.max(400).optional(), chest: positive.max(400).optional(), hips: positive.max(400).optional(),
  arm: positive.max(300).optional(), leg: positive.max(300).optional(), pulse: integer.min(20).max(300).optional(),
  activity: z.enum(['low', 'light', 'medium', 'high', 'veryHigh']).optional(),
  goal: z.enum(['lose', 'maintain', 'gain']).optional(), target: positive.max(700).optional(),
}).superRefine((value, ctx) => {
  if (value.birth && value.birth >= value.day)
    ctx.addIssue({ code: 'custom', path: ['birth'], message: 'Дата рождения должна предшествовать измерению' })
  if (value.weight && value.muscle && value.muscle > value.weight)
    ctx.addIssue({ code: 'custom', path: ['muscle'], message: 'Мышечная масса превышает вес' })
})
export const noticeTypes = ['upcoming', 'missed', 'measurement', 'inactivity', 'record', 'weekly', 'monthly', 'rest', 'round'] as const
export const settings = z.strictObject({
  calendar: z.enum(['day', 'week', 'month']), monday: z.boolean(), timeZone: zone,
  sports: z.array(z.enum(sports)), units: z.enum(['metric', 'imperial']), averageDays: integer.min(1).max(3650),
  quick: z.array(z.strictObject({ sets: integer.min(1).max(100), reps: integer.min(1).max(1000) })),
  restSeconds: integer.min(1), roundSeconds: integer.min(1), measurementDays: integer.min(1).max(3650),
  weeklyGoal: integer.max(99), weightGoal: positive.max(700).optional(),
  notices: z.record(z.enum(noticeTypes), z.boolean()), leadMinutes: integer.max(10080), inactivityDays: integer.min(1).max(3650),
  summaryHour: integer.max(23), missedMinutes: integer.max(10080), timerSound: z.boolean(),
})
export const defaults: Settings = {
  calendar: 'week', monday: true, timeZone: 'Asia/Yerevan', sports: [...sports], units: 'metric',
  averageDays: 28, quick: [[1, 12], [2, 12], [3, 8], [4, 6], [3, 10], [4, 12]].map(([sets, reps]) => ({ sets, reps })),
  restSeconds: 90, roundSeconds: 180, measurementDays: 14, weeklyGoal: 3,
  notices: { upcoming: true, missed: true, measurement: true, inactivity: true, record: true, weekly: true, monthly: true, rest: true, round: true },
  leadMinutes: 30, inactivityDays: 7, summaryHour: 9, missedMinutes: 0, timerSound: true,
}
export const backup = z.strictObject({
  version: z.literal(1), exercises: z.array(exercise), templates: z.array(template),
  workouts: z.array(workout), measurements: z.array(measurement), settings,
})
export const exerciseImport = z.strictObject({ version: z.literal(1), exercises: z.array(exercise) })
const completion =
  z.strictObject({ id: identifier, records: z.array(title), notify: z.boolean() })
export const workoutCompleted: EventContract<z.infer<typeof completion>> = { name: 'traning.workout.completed', version: 1, payload: completion }

export type Exercise = z.infer<typeof exercise>
export type Plan = z.infer<typeof plan>
export type Entry = z.infer<typeof entry>
export type Result = z.infer<typeof result>
export type Template = z.infer<typeof template>
export type Workout = z.infer<typeof workout>
export type WorkoutCalendarRow = Pick<Workout, 'id' | 'name' | 'startsAt' | 'endsAt' | 'sport' | 'minutes' |
  'status' | 'finishedAt' | 'scheduled' | 'seriesId'>
export type Measurement = z.infer<typeof measurement>
export type Settings = z.infer<typeof settings>
export type Backup = z.infer<typeof backup>
export type Notice = { id: string; label: string; createdAt: string; read: boolean }
