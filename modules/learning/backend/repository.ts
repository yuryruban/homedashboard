import { NotFoundException } from '@nestjs/common'
import { Prisma } from '../../../database/generated/client'
import type { CardContent, CardInput, DeckInput, DeckSettings, StudyMode } from '../contracts'
import { defaults } from '../contracts'
import type { SessionState } from '../learning'

export const models = ['learningDeck', 'learningDeckSettings', 'learningCard', 'learningProgress',
  'learningSession', 'learningAttempt', 'learningReview', 'learningPlan'] as const
type Db = Pick<Prisma.TransactionClient, typeof models[number]>
const active = { completedAt: null, abandonedAt: null }
const activeSessions = { where: active, select: { id: true, mode: true } } as const
const cardOrder = [{ position: 'asc' }, { id: 'asc' }] as const
const cardFields = { id: true, term: true, definition: true, position: true, progress: true } as const

export class LearningRepository {
  constructor(private readonly db: Db) {}

  async lock(id: string, contentChanged = false) {
    // A PostgreSQL row lock serializes writes to this deck, including answer retries.
    const updated = await this.db.learningDeck.updateMany({ where: { id }, data: {
      revision: { increment: 1 }, ...(contentChanged && { updatedAt: new Date() }),
    } })
    if (!updated.count) throw new NotFoundException('Набор не найден')
  }

  list() {
    return this.db.learningDeck.findMany({
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      include: { settings: true, sessions: activeSessions,
        cards: { select: { progress: { select: { stage: true, dueDay: true } } } } },
    })
  }

  plans(from: string, to: string, today: string) {
    return this.db.learningPlan.findMany({
      where: { OR: [{ day: { gte: from, lte: to } }, { day: today }, { day: { lt: today }, completedAt: null }] },
      select: { id: true, deckId: true, day: true, deck: { select: { title: true } },
        sessions: { where: { completedAt: { not: null } }, select: { id: true }, take: 1, orderBy: { completedAt: 'desc' } } },
    })
  }
  planned(id: string, deckId: string) {
    return this.db.learningPlan.findFirst({ where: { id, deckId } })
  }
  plan(deckId: string, day: string) {
    return this.db.learningPlan.upsert({ where: { deckId_day: { deckId, day } }, create: { deckId, day }, update: {} })
  }
  completePlan(id: string, completedAt: Date) {
    return this.db.learningPlan.update({ where: { id }, data: { completedAt } })
  }
  reviewsSince(start: Date) {
    return this.db.learningReview.findMany({ where: { createdAt: { gte: start } }, select: { createdAt: true } })
  }
  calendarReviews(from: string, to: string, today: string) {
    return this.db.learningReview.findMany({
      where: { OR: [{ scheduledDay: { gte: from, lte: to } }, { scheduledDay: today }] },
      select: { scheduledDay: true, sessionId: true, session: { select: { deckId: true } } },
      orderBy: [{ createdAt: 'desc' }, { sessionId: 'asc' }],
    })
  }

  async deck(id: string) {
    const deck = await this.db.learningDeck.findUnique({ where: { id }, include: {
      settings: true, sessions: activeSessions,
      cards: { select: cardFields, orderBy: [...cardOrder] },
    } })
    if (!deck) throw new NotFoundException('Набор не найден')
    return deck
  }

  create(input: DeckInput, settings = defaults) {
    return this.db.learningDeck.create({ data: { ...input, settings: { create: settings } }, select: { id: true } })
  }
  edit(id: string, input: DeckInput) {
    return this.db.learningDeck.update({ where: { id }, data: input, select: { id: true } })
  }
  async remove(id: string) {
    await this.db.learningDeck.delete({ where: { id } })
  }
  async clearCatalog() {
    await this.db.learningDeck.deleteMany()
  }
  async clearCards(deckId: string) {
    await this.db.learningPlan.deleteMany({ where: { deckId } })
    await this.db.learningSession.deleteMany({ where: { deckId } })
    await this.db.learningCard.deleteMany({ where: { deckId } })
  }
  settings(deckId: string) {
    return this.db.learningDeckSettings.findUnique({ where: { deckId } })
  }
  async configure(deckId: string, settings: DeckSettings) {
    await this.db.learningDeckSettings.upsert({ where: { deckId }, create: { deckId, ...settings }, update: settings })
  }

  private async nextPosition(deckId: string) {
    const last = await this.db.learningCard.findFirst({ where: { deckId }, orderBy: { position: 'desc' },
      select: { position: true } })
    return (last?.position ?? -1) + 1
  }
  async add(deckId: string, input: CardInput) {
    return this.db.learningCard.create({ data: { ...input, deckId, position: await this.nextPosition(deckId) } })
  }
  async addMany(deckId: string, inputs: Array<CardInput & { id?: string }>) {
    const start = await this.nextPosition(deckId)
    return this.db.learningCard.createMany({
      data: inputs.map((input, index) => ({ ...input, deckId, position: start + index })),
      skipDuplicates: true,
    })
  }
  async editCard(deckId: string, id: string, input: CardInput) {
    const updated = await this.db.learningCard.updateMany({ where: { deckId, id }, data: input })
    if (!updated.count) throw new NotFoundException('Карточка не найдена')
  }
  async removeCard(deckId: string, id: string) {
    const removed = await this.db.learningCard.deleteMany({ where: { deckId, id } })
    if (!removed.count) throw new NotFoundException('Карточка не найдена')
  }

  async move(deckId: string, id: string, targetId: string) {
    const cards = await this.db.learningCard.findMany({ where: { deckId, id: { in: [id, targetId] } } })
    const source = cards.find(card => card.id === id)
    const target = cards.find(card => card.id === targetId)
    if (!source || !target) throw new NotFoundException('Карточка не найдена')
    if (source.position === target.position) return
    const forward = source.position < target.position
    const range = forward ? { gt: source.position, lte: target.position } : { gte: target.position, lt: source.position }
    await this.db.learningCard.updateMany({ where: { deckId, position: range }, data: { position: { increment: forward ? -1 : 1 } } })
    await this.db.learningCard.update({ where: { id }, data: { position: target.position } })
  }

  async session(id: string, deckId: string, mode: StudyMode = 'memory') {
    const session = await this.db.learningSession.findFirst({ where: { id, deckId, mode, abandonedAt: null } })
    if (!session) throw new NotFoundException('Сессия не найдена')
    return session
  }
  start(deckId: string, timeZone: string, snapshot: CardContent[], state: SessionState, planId?: string) {
    return this.db.learningSession.create({ data: { deckId, mode: 'memory', timeZone, cardCount: state.selected.length, snapshot: snapshot.map(card => ({ ...card })),
      state: { ...state }, planId } })
  }
  async startFlash(deckId: string, timeZone: string, cards: CardContent[]) {
    await this.db.learningSession.updateMany({ where: { ...active, deckId, mode: 'flash' },
      data: { abandonedAt: new Date(), snapshot: Prisma.DbNull } })
    return this.db.learningSession.create({ data: { deckId, timeZone, mode: 'flash', cardCount: cards.length,
      snapshot: cards.map(card => ({ ...card })) } })
  }
  saveState(id: string, state: SessionState) {
    return this.db.learningSession.update({ where: { id }, data: { state: { ...state } } })
  }
  finish(id: string, completedAt: Date) {
    return this.db.learningSession.update({ where: { id }, data: { completedAt, snapshot: Prisma.DbNull, state: Prisma.DbNull } })
  }
  async abandon(id: string, deckId: string) {
    const result = await this.db.learningSession.updateMany({ where: { id, deckId, ...active, mode: 'memory' },
      data: { abandonedAt: new Date(), snapshot: Prisma.DbNull, state: Prisma.DbNull } })
    if (!result.count) throw new NotFoundException('Активная сессия не найдена')
  }
  record(data: Prisma.LearningAttemptUncheckedCreateInput) {
    return this.db.learningAttempt.create({ data })
  }
  attempt(sessionId: string, sequence: number) {
    return this.db.learningAttempt.findUnique({ where: { sessionId_sequence: { sessionId, sequence } } })
  }
  errors(sessionId: string) {
    return this.db.learningAttempt.count({ where: { sessionId, correct: false } })
  }
  attempts(sessionId: string) {
    return this.db.learningAttempt.findMany({ where: { sessionId }, select: { cardId: true, correct: true, firstAttempt: true } })
  }
  async reviewMany(reviews: Prisma.LearningReviewUncheckedCreateInput[]) {
    await this.db.learningProgress.createMany({ data: reviews.filter(review => review.fromStage === 1).map(review => ({
      cardId: review.cardId, stage: review.toStage, dueDay: review.dueDay, lastAt: review.createdAt,
    })) })
    const groups = new Map<string, typeof reviews>()
    for (const review of reviews) {
      if (review.fromStage === 1) continue
      const key = review.toStage + ':' + review.dueDay
      const group = groups.get(key) ?? []
      group.push(review)
      groups.set(key, group)
    }
    for (const group of groups.values()) {
      const [review] = group
      for (let index = 0; index < group.length; index += 1000) {
        await this.db.learningProgress.updateMany({ where: { cardId: { in: group.slice(index, index + 1000).map(row => row.cardId) } },
          data: { stage: review.toStage, dueDay: review.dueDay, lastAt: review.createdAt } })
      }
    }
    await this.db.learningReview.createMany({ data: reviews })
  }

  firstAttempts() {
    return this.db.learningSession.findMany({ where: { completedAt: { not: null }, mode: 'memory' },
      select: { deckId: true, attempts: { where: { firstAttempt: true }, select: { correct: true } } } })
  }
  answerCounts(deckId: string) {
    return this.db.learningAttempt.groupBy({ by: ['cardId', 'correct', 'firstAttempt'],
      where: { session: { deckId, completedAt: { not: null } } }, _count: { _all: true } })
  }
  finished(deckId: string) {
    return this.db.learningSession.findMany({
      where: { deckId, completedAt: { not: null } },
      select: { completedAt: true, reviews: { select: { toStage: true, fromStage: true } },
        attempts: { select: { cardId: true, correct: true, firstAttempt: true } } },
    })
  }
  async history(deckId: string, cardId: string) {
    const card = await this.db.learningCard.findFirst({ where: { id: cardId, deckId }, select: cardFields })
    if (!card) throw new NotFoundException('Карточка не найдена')
    const reviews = await this.db.learningReview.findMany({
      where: { cardId }, orderBy: { createdAt: 'desc' },
      include: { session: { select: { attempts: { where: { cardId }, orderBy: { sequence: 'asc' },
        select: { exercise: true, correct: true, firstAttempt: true, createdAt: true } } } } },
    })
    return { card, reviews: reviews.map(({ session, ...review }) => ({ ...review, attempts: session.attempts })) }
  }
}
