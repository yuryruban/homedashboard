import type { CardContent, ListName, Target } from './contracts'

type Schedule = { stage: number; dueDay: string | null }
export const normalize = (answer: string) => answer.normalize('NFC').trim().replace(/\s+/gu, ' ').toLowerCase()
export function dayAt(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(date)
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)!.value
  return [get('year'), get('month'), get('day')].join('-')
}
export function addDays(day: string, days: number) {
  const date = new Date(day + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

const intervals = [0, 0, 1, 3, 7, 14, 30]
export function nextReview(current: Schedule, day: string, hadError: boolean): Schedule {
  if (hadError || current.stage === 1) return { stage: 2, dueDay: addDays(day, 1) }
  if (!current.dueDay || current.dueDay > day) return current
  const stage = current.stage + 1
  return { stage, dueDay: stage === 7 ? null : addDays(day, intervals[stage]) }
}

export function inList(card: Schedule, list: ListName, today: string): boolean {
  const due = card.dueDay
  switch (list) {
    case 'all': return true
    case 'new': return card.stage === 1
    case 'overdue': return due !== null && due < today
    case 'today': return due === today
    case 'tomorrow': return due === addDays(today, 1)
    case 'week': return due !== null && due > today && due <= addDays(today, 7)
    case 'month': return due !== null && due > today && due <= addDays(today, 30)
    case 'learned': return card.stage === 7
    case 'due': return due !== null && due <= today
    case 'focus': return card.stage === 1 || (due !== null && due <= today)
  }
}

export function shuffled<T>(items: readonly T[], random = Math.random): T[] {
  const result = [...items]
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

export function selectCards<T extends CardContent & Schedule>(cards: T[], target: Target, today: string,
  limit: number | null, shuffle: boolean): T[] {
  const selected = new Set(target.kind === 'selection' ? target.ids : [])
  let candidates = cards.filter(card => {
    if (target.kind === 'selection') return selected.has(card.id)
    if (target.kind === 'stage') return card.stage === target.stage
    if (target.kind === 'date') return card.stage > 1 && card.stage < 7 && card.dueDay === target.day
    return inList(card, target.list, today)
  })
  if (shuffle) candidates = shuffled(candidates)
  if (limit !== null && candidates.length > limit) {
    const priority = (card: Schedule) => card.dueDay && card.dueDay < today ? 0
      : card.dueDay === today ? 1 : card.stage === 1 ? 2 : 3
    const chosen = new Set([...candidates].sort((a, b) => priority(a) - priority(b)).slice(0, limit).map(card => card.id))
    candidates = candidates.filter(card => chosen.has(card.id))
  }
  return candidates
}

export function exerciseText(card: CardContent, exercise: number) {
  return exercise === 1 ? { prompt: card.term, answer: card.definition } : { prompt: card.definition, answer: card.term }
}

export function choices(card: CardContent, cards: CardContent[], exercise: number) {
  if (exercise === 3) return []
  const { prompt, answer } = exerciseText(card, exercise)
  const excluded = new Set([normalize(answer)])
  const unique = new Map<string, string>()
  const key = normalize(prompt)
  for (const other of cards) {
    const pair = exerciseText(other, exercise)
    const answerKey = normalize(pair.answer)
    if (key === normalize(pair.prompt)) excluded.add(answerKey)
    unique.set(answerKey, pair.answer)
  }
  for (const key of excluded) unique.delete(key)
  return shuffled([answer, ...shuffled([...unique.values()]).slice(0, 3)])
}

export interface SessionState {
  target?: Target
  exercise: number
  sequence: number
  selected: number[]
  round: number[]
  cursor: number
  mistakes: number[]
  retry: boolean
  options: string[]
}

export function initialState(selected: number[]): SessionState {
  return { exercise: 1, sequence: 0, selected, round: selected, cursor: 0, mistakes: [], retry: false, options: [] }
}

export function advance(state: SessionState, correct: boolean): SessionState | null {
  const mistakes = correct ? state.mistakes : [...state.mistakes, state.round[state.cursor]]
  const sequence = state.sequence + 1
  if (state.cursor + 1 < state.round.length) return { ...state, sequence, cursor: state.cursor + 1, mistakes }
  if (mistakes.length) return { ...state, sequence, cursor: 0, round: shuffled(mistakes), mistakes: [], retry: true }
  if (state.exercise === 3) return null
  return { ...state, sequence, exercise: state.exercise + 1, cursor: 0, round: state.selected, mistakes: [], retry: false }
}

export function score(attempts: { correct: boolean; firstAttempt: boolean }[]) {
  const correct = attempts.filter(attempt => attempt.correct).length
  const first = attempts.filter(attempt => attempt.firstAttempt)
  return { correct, incorrect: attempts.length - correct,
    firstAccuracy: first.length ? Math.round(100 * first.filter(attempt => attempt.correct).length / first.length) : 0 }
}

