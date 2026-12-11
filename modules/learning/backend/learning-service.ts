import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common'
import { Platform } from '../../../core/backend/platform'
import type { CalendarRange } from '../../../packages/sdk/calendar'
import type { Prisma, LearningSession } from '../../../database/generated/client'
import { completed, deckSettings, defaults, id, preferences } from '../contracts'
import type { AnswerInput, CardContent, CardInput, DeckSettings, Feedback, LearningCard, MemorySession,
  LearningCalendar, Result, StudyInput } from '../contracts'
import { advance, choices, dayAt, exerciseText, initialState, inList, nextReview, normalize, score, selectCards } from '../learning'
import type { SessionState } from '../learning'
import { LearningRepository, models } from './repository'
import { calculateStatistics } from './statistics'

type Scope = Pick<Prisma.TransactionClient, typeof models[number]>
type DeckRow = Awaited<ReturnType<LearningRepository['list']>>[number]
type CardRow = Awaited<ReturnType<LearningRepository['deck']>>['cards'][number]

function settingsOf(value: DeckRow['settings']): DeckSettings {
  if (!value) return defaults
  const { deckId: _, ...settings } = value
  return deckSettings.parse(settings)
}

function summarize(deck: DeckRow, today: string, firstAccuracy: number | null) {
  const stageCounts = Array<number>(7).fill(0)
  let todayCount = 0, overdueCount = 0, tomorrowCount = 0
  for (const { progress } of deck.cards) {
    stageCounts[(progress?.stage ?? 1) - 1]++
    if (!progress) continue
    if (inList(progress, 'today', today)) todayCount++
    if (inList(progress, 'overdue', today)) overdueCount++
    if (inList(progress, 'tomorrow', today)) tomorrowCount++
  }
  return { id: deck.id, title: deck.title, description: deck.description, image: deck.image, createdAt: deck.createdAt, updatedAt: deck.updatedAt,
    settings: settingsOf(deck.settings), cardCount: deck.cards.length, activeSession: deck.sessions.find(session => session.mode === 'memory')?.id ?? null,
    activeFlash: deck.sessions.find(session => session.mode === 'flash')?.id ?? null,
    stageCounts, todayCount, overdueCount, tomorrowCount, firstAccuracy,
    dueCount: todayCount + overdueCount, learnedCount: stageCounts[6] }
}

function showCard(row: CardRow, errors = 0): LearningCard {
  return { id: row.id, term: row.term, definition: row.definition, stage: row.progress?.stage ?? 1,
    dueDay: row.progress?.dueDay ?? null, lastAt: row.progress?.lastAt.toISOString() ?? null, errors }
}

@Injectable()
export class LearningService {
  private readonly module
  private readonly repo
  private readonly preferences

  constructor(private readonly platform: Platform) {
    this.module = platform.context(id, models)
    this.repo = new LearningRepository(this.module.db)
    this.preferences = this.module.settings(preferences, { timeZone: null })
  }

  read<T>(fn: (repo: LearningRepository) => Promise<T>) {
    return this.platform.modules.run(id, () => fn(this.repo))
  }
  write<T>(deckId: string | null, contentChanged: boolean, fn: (repo: LearningRepository, tx: Scope) => Promise<T>) {
    return this.platform.modules.run(id, () => this.module.transaction(async tx => {
      const repo = new LearningRepository(tx)
      if (deckId) await repo.lock(deckId, contentChanged)
      return fn(repo, tx)
    }))
  }

  private async zone(browser?: string) { return (await this.preferences.get()).timeZone ?? browser ?? 'UTC' }
  getPreferences() { return this.platform.modules.run(id, () => this.preferences.get()) }
  savePreferences(input: unknown) { return this.platform.modules.run(id, () => this.preferences.save(input)) }

  calendar({ from, to }: CalendarRange, browser?: string): Promise<LearningCalendar> {
    return this.read(async repo => {
      const zone = await this.zone(browser)
      const now = new Date()
      const today = dayAt(now, zone)
      const [decks, plans, reviews, calendarReviews] = await Promise.all([
        repo.list(), repo.plans(from, to, today), repo.reviewsSince(new Date(now.getTime() - 48 * 3600_000)),
        repo.calendarReviews(from, to, today),
      ])
      const repeats: LearningCalendar['repeats'] = []
      const overdue: LearningCalendar['overdue'] = []
      for (const deck of decks) {
        const dates = new Map<string, number>()
        let past = 0
        for (const { progress } of deck.cards) {
          if (!progress?.dueDay) continue
          const day = progress.dueDay
          if (day < today) past++
          if ((day >= from && day <= to) || day === today) dates.set(day, (dates.get(day) ?? 0) + 1)
        }
        for (const [day, count] of dates) repeats.push({ deckId: deck.id, title: deck.title, day, count })
        if (past) overdue.push({ deckId: deck.id, title: deck.title, count: past })
      }
      const titles = new Map(decks.map(deck => [deck.id, deck.title]))
      const pendingDays = new Set(repeats.map(row => row.deckId + ':' + row.day))
      const completedRepeats = new Map<string, LearningCalendar['completedRepeats'][number]>()
      for (const { scheduledDay, sessionId, session: { deckId } } of calendarReviews) {
        const key = deckId + ':' + scheduledDay
        const title = titles.get(deckId)
        if (scheduledDay && title && !pendingDays.has(key) && !completedRepeats.has(key)) {
          completedRepeats.set(key, { deckId, title, day: scheduledDay, sessionId })
        }
      }
      return { today, repeats, overdue, completedRepeats: [...completedRepeats.values()],
        reviewed: reviews.filter(row => dayAt(row.createdAt, zone) === today).length,
        plans: plans.map(({ deck, sessions, ...plan }) => ({ ...plan, title: deck.title, sessionId: sessions[0]?.id ?? null })) }
    })
  }

  plan(deck: string, day: string) {
    return this.write(deck, false, repo => repo.plan(deck, day))
  }

  list(browser?: string) {
    return this.read(async repo => {
      const [decks, timeZone, sessions] = await Promise.all([repo.list(), this.zone(browser), repo.firstAttempts()])
      const today = dayAt(new Date(), timeZone)
      const accuracy = new Map<string, { correct: number; total: number }>()
      for (const session of sessions) {
        const count = accuracy.get(session.deckId) ?? { correct: 0, total: 0 }
        count.total += session.attempts.length
        count.correct += session.attempts.filter(attempt => attempt.correct).length
        accuracy.set(session.deckId, count)
      }
      return decks.map(deck => {
        const count = accuracy.get(deck.id)
        return summarize(deck, today, count?.total ? Math.round(100 * count.correct / count.total) : null)
      })
    })
  }
  detail(id: string, browser?: string) {
    return this.read(async repo => {
      const [deck, timeZone, answers] = await Promise.all([repo.deck(id), this.zone(browser), repo.answerCounts(id)])
      const today = dayAt(new Date(), timeZone)
      const errors = new Map<string, number>()
      let first = 0, correct = 0
      for (const answer of answers) {
        const count = answer._count._all
        if (!answer.correct) errors.set(answer.cardId, (errors.get(answer.cardId) ?? 0) + count)
        if (answer.firstAttempt) {
          first += count
          if (answer.correct) correct += count
        }
      }
      return { ...summarize(deck, today, first ? Math.round(100 * correct / first) : null),
        timeZone, today, cards: deck.cards.map(card => showCard(card, errors.get(card.id))) }
    })
  }
  duplicate(id: string) {
    return this.write(id, false, async repo => {
      const deck = await repo.deck(id)
      const copy = await repo.create({ title: deck.title.slice(0, 112) + ' (копия)', description: deck.description, image: deck.image }, settingsOf(deck.settings))
      if (deck.cards.length) await repo.addMany(copy.id, deck.cards.map(({ term, definition }) => ({ term, definition })))
      return copy
    })
  }
  statistics(id: string, browser?: string) {
    return this.read(async repo => {
      const [deck, timeZone, sessions] = await Promise.all([repo.deck(id), this.zone(browser), repo.finished(id)])
      const today = dayAt(new Date(), timeZone)
      return calculateStatistics(deck.cards.map(card => showCard(card)), sessions, today, timeZone)
    })
  }
  history(deckId: string, cardId: string) {
    return this.read(async repo => {
      const { card, reviews } = await repo.history(deckId, cardId)
      return { card: showCard(card), reviews }
    })
  }
  importCards(id: string, cards: (CardInput & { id: string })[]) {
    return this.write(id, true, repo => repo.addMany(id, cards))
  }

  start(deckId: string, input: StudyInput) {
    return this.platform.modules.run(id, async () => {
      const zone = await this.zone(input.zone)
      return this.module.transaction(async tx => {
        const repo = new LearningRepository(tx)
        await repo.lock(deckId)
        const deck = await repo.deck(deckId)
        const settings = settingsOf(deck.settings)
        const plan = input.planId ? await repo.planned(input.planId, deckId) : null
        if (input.planId && !plan) throw new NotFoundException('Занятие не найдено')
        if (plan && (plan.completedAt || input.mode !== 'memory')) throw new BadRequestException('Занятие уже завершено или выбрана другая форма обучения')
        if (input.mode === 'flash') {
          const selected = this.selection(deck.cards, input, zone, settings.flashLimit, settings.shuffle)
          const cards = selected.map(({ id, term, definition }) => ({ id, term, definition }))
          const session = await repo.startFlash(deckId, zone, cards)
          return { mode: 'flash' as const, session: this.showFlash(session) }
        }
        const activeSession = deck.sessions.find(session => session.mode === 'memory')
        const exactRepeat = input.target.kind === 'date' || input.target.kind === 'list' && input.target.list === 'overdue'
        if ((plan || exactRepeat) && activeSession) {
          const existing = await repo.session(activeSession.id, deckId)
          const state = existing.state as unknown as SessionState
          if ((plan && existing.planId === plan.id) ||
              (!plan && !existing.planId && JSON.stringify(state?.target) === JSON.stringify(input.target))) {
            return { mode: 'memory' as const, session: this.showSession(existing, settings.keyboard) }
          }
        }
        if (activeSession && !input.replaceActive) {
          throw new ConflictException('Сначала продолжите или завершите текущую сессию')
        }
        const selected = this.selection(deck.cards, input, zone, settings.memoryLimit, settings.shuffle)
        const snapshot = deck.cards.map(({ id, term, definition }) => ({ id, term, definition }))
        const indices = new Map(snapshot.map((card, index) => [card.id, index]))
        const state = { ...initialState(selected.map(card => indices.get(card.id)!)), target: input.target }
        this.prepareQuestion(state, snapshot)
        if (activeSession) await repo.abandon(activeSession.id, deckId)
        const session = await repo.start(deckId, zone, snapshot, state, plan?.id)
        return { mode: 'memory' as const, session: this.showSession(session, settings.keyboard) }
      })
    })
  }

  private showFlash(session: LearningSession) {
    return { id: session.id, cards: (session.snapshot ?? []) as unknown as CardContent[], cardCount: session.cardCount, completed: Boolean(session.completedAt) }
  }
  flash(deckId: string, sessionId: string) {
    return this.read(async repo => this.showFlash(await repo.session(sessionId, deckId, 'flash')))
  }
  completeFlash(deckId: string, sessionId: string) {
    return this.write(deckId, false, async (repo, tx) => {
      const session = await repo.session(sessionId, deckId, 'flash')
      if (!session.completedAt) {
        await repo.finish(sessionId, new Date())
        await this.module.publish(completed, { sessionId, deckId, cardCount: session.cardCount, mode: 'flash' }, tx)
      }
    })
  }

  private selection(cards: CardRow[], input: StudyInput, zone: string, limit: number | null, shuffle: boolean) {
    if (input.target.kind === 'selection') {
      const ids = new Set(cards.map(card => card.id))
      if (input.target.ids.some(id => !ids.has(id))) throw new BadRequestException('Некоторые карточки отсутствуют в наборе')
    }
    const selected = selectCards(cards.map(card => showCard(card)), input.target, dayAt(new Date(), zone), limit, shuffle)
    if (!selected.length) throw new BadRequestException('В выбранном списке нет карточек')
    return selected
  }
  private prepareQuestion(state: SessionState, snapshot: CardContent[]) {
    state.options = choices(snapshot[state.round[state.cursor]], snapshot, state.exercise)
  }
  private showSession(session: LearningSession, keyboard: DeckSettings['keyboard'], result: Result | null = null, incorrect = 0): MemorySession {
    const state = session.state as unknown as SessionState | null
    const snapshot = session.snapshot as unknown as CardContent[] | null
    const question = state && snapshot ? { sequence: state.sequence, exercise: state.exercise,
      prompt: exerciseText(snapshot[state.round[state.cursor]], state.exercise).prompt, options: state.options, retry: state.retry } : null
    return { id: session.id, keyboard, question, result, done: state ? state.cursor : session.cardCount,
      total: state ? state.round.length : session.cardCount, cardCount: session.cardCount,
      target: state?.target ?? null, incorrect: result?.incorrect ?? incorrect,
      pendingRetries: state ? state.mistakes.length + (state.retry ? state.round.length - state.cursor : 0) : 0 }
  }
  private makeResult(session: LearningSession, attempts: Awaited<ReturnType<LearningRepository['attempts']>>): Result {
    return { ...score(attempts), cardCount: session.cardCount,
      errorCards: new Set(attempts.filter(attempt => !attempt.correct).map(attempt => attempt.cardId)).size,
      completedAt: session.completedAt!.toISOString() }
  }

  session(deckId: string, id: string) {
    return this.read(async repo => {
      const [session, settings] = await Promise.all([repo.session(id, deckId), repo.settings(deckId)])
      const result = session.completedAt ? this.makeResult(session, await repo.attempts(id)) : null
      return this.showSession(session, settingsOf(settings).keyboard, result, result ? 0 : await repo.errors(id))
    })
  }

  answer(deckId: string, id: string, input: AnswerInput) {
    return this.write(deckId, false, async (repo, tx) => {
      let session = await repo.session(id, deckId)
      const keyboard = settingsOf(await repo.settings(deckId)).keyboard
      const previous = await repo.attempt(id, input.sequence)
      if (previous) {
        const result = session.completedAt ? this.makeResult(session, await repo.attempts(id)) : null
        return { session: this.showSession(session, keyboard, result, result ? 0 : await repo.errors(id)),
          feedback: { correct: previous.correct, correctAnswer: previous.correctAnswer } satisfies Feedback }
      }
      const state = session.state as unknown as SessionState | null
      const snapshot = session.snapshot as unknown as CardContent[] | null
      if (!state || !snapshot || state.sequence !== input.sequence) throw new ConflictException('Вопрос уже изменился. Обновите сессию.')
      if (state.exercise !== 3 && !state.options.includes(input.answer)) throw new BadRequestException('Выберите один из вариантов')
      const card = snapshot[state.round[state.cursor]]
      const { answer: correctAnswer } = exerciseText(card, state.exercise)
      const correct = normalize(input.answer) === normalize(correctAnswer)
      await repo.record({ cardId: card.id, sessionId: id, sequence: input.sequence, correct, correctAnswer,
        exercise: state.exercise, firstAttempt: !state.retry })
      const feedback: Feedback = { correct, correctAnswer }
      const next = advance(state, correct)
      if (next) {
        this.prepareQuestion(next, snapshot)
        session = await repo.saveState(id, next)
        return { session: this.showSession(session, keyboard, null, await repo.errors(id)), feedback }
      }
      const attempts = await repo.attempts(id)
      const errorCards = new Set(attempts.filter(attempt => !attempt.correct).map(attempt => attempt.cardId))
      const now = new Date()
      const today = dayAt(now, session.timeZone)
      const selected = new Set(state.selected.map(index => snapshot[index].id))
      const deck = await repo.deck(deckId)
      await repo.reviewMany(deck.cards.filter(card => selected.has(card.id)).map(card => {
        const current = card.progress ?? { stage: 1, dueDay: null }
        const hadError = errorCards.has(card.id)
        const review = nextReview(current, today, hadError)
        return { sessionId: id, cardId: card.id, fromStage: current.stage, toStage: review.stage,
          dueDay: review.dueDay, scheduledDay: current.dueDay, hadError, createdAt: now }
      }))
      session = await repo.finish(id, now)
      if (session.planId) await repo.completePlan(session.planId, now)
      await this.module.publish(completed, { sessionId: id, deckId, cardCount: session.cardCount, mode: 'memory' }, tx)
      return { session: this.showSession(session, keyboard, this.makeResult(session, attempts)), feedback }
    })
  }
}
