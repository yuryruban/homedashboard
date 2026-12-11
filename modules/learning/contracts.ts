import { z } from 'zod'
import type { EventContract } from '../../packages/sdk'

export const id = 'learning'
export const identifier = z.uuid()
export const coverImage = z.string().max(24000).regex(/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/)
  .refine(value => {
    try {
      const header = atob(value.slice(23, 39))
      return header.startsWith('RIFF') && header.slice(8) === 'WEBP' && (value.length - 23) % 4 === 0
    } catch { return false }
  }, 'Некорректное изображение обложки')
export const deckInput = z.strictObject({
  title: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).default(''),
  image: coverImage.nullable().optional(),
})
export const cardInput = z.strictObject({
  term: z.string().trim().min(1).max(1000),
  definition: z.string().trim().min(1).max(4000),
})
export const deckSettings = z.strictObject({
  shuffle: z.boolean(),
  flashLimit: z.number().int().positive().max(2147483647).nullable(),
  memoryLimit: z.number().int().positive().max(2147483647).nullable(),
  keyboard: z.enum(['ru', 'en', 'hy']),
})
export const defaults: DeckSettings = { shuffle: true, flashLimit: null, memoryLimit: null, keyboard: 'ru' }
export const timeZone = z.string().min(1).max(100).refine(value => {
  try { new Intl.DateTimeFormat('en', { timeZone: value }); return !/^[+-]/.test(value) }
  catch { return false }
}, 'Некорректный часовой пояс')
export const preferences = z.strictObject({ timeZone: timeZone.nullable() })
export const zoneQuery = z.strictObject({ zone: timeZone.optional() })
export const lists = ['all', 'new', 'overdue', 'today', 'tomorrow', 'week', 'month', 'learned', 'due', 'focus'] as const
export const target = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('date'), day: z.iso.date() }),
  z.strictObject({ kind: z.literal('list'), list: z.enum(lists) }),
  z.strictObject({ kind: z.literal('stage'), stage: z.number().int().min(1).max(7) }),
  z.strictObject({ kind: z.literal('selection'), ids: z.array(identifier).min(1) }),
])
export const studyMode = z.enum(['flash', 'memory'])
export const studyInput = z.strictObject({
  planId: identifier.optional(),
  mode: studyMode,
  replaceActive: z.boolean().optional(),
  target,
  zone: timeZone.optional(),
})
export const planInput = z.strictObject({ deckId: identifier, day: z.iso.date() })
export interface LearningCalendar {
  today: string
  reviewed: number
  repeats: { deckId: string; title: string; day: string; count: number }[]
  completedRepeats: { deckId: string; title: string; day: string; sessionId: string }[]
  overdue: { deckId: string; title: string; count: number }[]
  plans: { id: string; deckId: string; title: string; day: string; sessionId: string | null }[]
}
export const answerInput = z.strictObject({
  sequence: z.number().int().min(0).max(2147483647),
  answer: z.string().max(4000),
})
export const importInput = z.strictObject({
  cards: z.array(cardInput.extend({ id: identifier })).min(1),
})
export const moveInput = z.strictObject({ targetId: identifier })
export const importFile = z.array(cardInput).min(1)
export const completed: EventContract<{ sessionId: string; deckId: string; cardCount: number; mode: StudyMode }> = {
  name: 'learning.session.completed', version: 1,
  payload: z.strictObject({ sessionId: identifier, deckId: identifier, cardCount: z.number().int().positive(), mode: studyMode }),
}

export type DeckInput = z.input<typeof deckInput>
export type CardInput = z.infer<typeof cardInput>
export type DeckSettings = z.infer<typeof deckSettings>
export type Target = z.infer<typeof target>
export type StudyMode = z.infer<typeof studyMode>
export type StudyInput = z.infer<typeof studyInput>
export type AnswerInput = z.infer<typeof answerInput>
export type ListName = typeof lists[number]
export interface CardContent extends CardInput { id: string }
export interface LearningCard extends CardContent { stage: number; dueDay: string | null; lastAt: string | null; errors: number }
export interface Deck extends Required<DeckInput> {
  id: string; createdAt: string; updatedAt: string; settings: DeckSettings
  stageCounts: number[]; todayCount: number; overdueCount: number; tomorrowCount: number; firstAccuracy: number | null
  cardCount: number; dueCount: number; learnedCount: number; activeSession: string | null; activeFlash: string | null
}
export interface DeckDetail extends Deck { today: string; timeZone: string; cards: LearningCard[] }
export interface Question { sequence: number; exercise: number; prompt: string; options: string[]; retry: boolean }
export interface Score { correct: number; incorrect: number; firstAccuracy: number }
export interface Result extends Score { cardCount: number; errorCards: number; completedAt: string }
export interface MemorySession {
  id: string; keyboard: DeckSettings['keyboard']; question: Question | null; result: Result | null
  done: number; total: number; cardCount: number; incorrect: number; pendingRetries: number; target: Target | null
}
export interface Feedback { correct: boolean; correctAnswer: string }
export interface FlashSession { id: string; cards: CardContent[]; cardCount: number; completed: boolean }
export type StudyResponse = { mode: 'flash'; session: FlashSession } | { mode: 'memory'; session: MemorySession }
export interface Review {
  sessionId: string; createdAt: string; fromStage: number; toStage: number; hadError: boolean; dueDay: string | null
  attempts: { exercise: number; correct: boolean; firstAttempt: boolean; createdAt: string }[]
}
export interface Statistics extends Score {
  completedSessions: number; streak: number; bestStreak: number; recentSessions: number
  accuracyChange: number | null; progressChange: number
  difficult: { id: string; term: string; errors: number }[]
  activity: { day: string; reviewed: number; learned: number }[]
  forecast: { day: string; count: number }[]
}
export const listLabels: Record<ListName, string> = {
  all: 'Все карточки', new: 'Неизученные', overdue: 'Просроченные повторения', today: 'Повторение сегодня',
  tomorrow: 'Повторение завтра', week: 'В ближайшие 7 дней', month: 'В ближайшие 30 дней',
  learned: 'Изученные', due: 'Учить сегодня', focus: 'Сегодняшний фокус',
}
export const stages = ['Неизученные', 'Через 1 день', 'Через 3 дня', 'Через 7 дней',
  'Через 14 дней', 'Через 30 дней', 'Изученные']

