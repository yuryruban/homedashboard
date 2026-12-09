import { addDays, dayAt, score } from '../learning'
import type { LearningCard, Statistics } from '../contracts'

interface Finished {
  completedAt: Date | null
  attempts: { cardId: string; correct: boolean; firstAttempt: boolean }[]
  reviews: { fromStage: number; toStage: number }[]
}

export function calculateStatistics(cards: LearningCard[], sessions: Finished[], today: string, zone: string): Statistics {
  const attempts = sessions.flatMap(session => session.attempts)
  const errors = new Map<string, number>()
  for (const attempt of attempts) {
    if (!attempt.correct) errors.set(attempt.cardId, (errors.get(attempt.cardId) ?? 0) + 1)
  }
  const difficult = cards.map(({ id, term }) => ({ id, term, errors: errors.get(id) ?? 0 }))
    .filter(card => card.errors > 0).sort((a, b) => b.errors - a.errors)
  const days = new Map<string, Statistics['activity'][number]>()
  const recentStart = addDays(today, -6)
  const previousStart = addDays(today, -13)
  const firstAttempts = [{ total: 0, correct: 0 }, { total: 0, correct: 0 }]
  let recentSessions = 0
  let netLearned = 0
  for (const session of sessions) {
    if (!session.completedAt) continue
    const day = dayAt(session.completedAt, zone)
    if (day >= recentStart && day <= today) {
      recentSessions++
      netLearned += session.reviews.reduce((sum, review) =>
        sum + Number(review.toStage === 7) - Number(review.fromStage === 7), 0)
    }
    if (day >= previousStart && day <= today) {
      const period = firstAttempts[day >= recentStart ? 0 : 1]
      for (const attempt of session.attempts) {
        if (!attempt.firstAttempt) continue
        period.total++
        if (attempt.correct) period.correct++
      }
    }
    const entry = days.get(day) ?? { day, reviewed: 0, learned: 0 }
    entry.reviewed += session.reviews.length
    entry.learned += session.reviews.filter(review => review.fromStage !== 7 && review.toStage === 7).length
    days.set(day, entry)
  }
  let streak = 0
  let day = days.has(today) ? today : addDays(today, -1)
  while (days.has(day)) {
    streak++
    day = addDays(day, -1)
  }
  const activity = [...days.values()].sort((a, b) => a.day.localeCompare(b.day))
  let bestStreak = 0
  let run = 0
  let previousDay = ''
  for (const entry of activity) {
    run = previousDay && addDays(previousDay, 1) === entry.day ? run + 1 : 1
    bestStreak = Math.max(bestStreak, run)
    previousDay = entry.day
  }
  const [recent, previous] = firstAttempts
  const accuracyChange = recent.total && previous.total
    ? Math.round(100 * (recent.correct / recent.total - previous.correct / previous.total)) : null
  const progressChange = cards.length ? Math.round(100 * netLearned / cards.length) : 0
  const counts = new Map<string, number>()
  for (const { dueDay } of cards) {
    if (dueDay) counts.set(dueDay, (counts.get(dueDay) ?? 0) + 1)
  }
  const forecast = Array.from({ length: 30 }, (_, index) => {
    const day = addDays(today, index + 1)
    return { day, count: counts.get(day) ?? 0 }
  })
  return { ...score(attempts), completedSessions: sessions.length, streak, bestStreak, recentSessions,
    accuracyChange, progressChange, difficult, activity, forecast }
}
