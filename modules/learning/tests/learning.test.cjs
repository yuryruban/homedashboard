const assert = require('node:assert/strict')
const test = require('node:test')
const { advance, addDays, choices, dayAt, initialState, inList, nextReview, normalize,
  score, selectCards } = require('../../../apps/backend/dist/modules/learning/learning')
const { calculateStatistics } = require('../../../apps/backend/dist/modules/learning/backend/statistics')

test('Learning follows all seven stages without advancing early or twice in a day', () => {
  let schedule = { stage: 1, dueDay: null }
  let day = '2024-02-28'
  const steps = [
    [2, '2024-02-29'], [3, '2024-03-03'], [4, '2024-03-10'],
    [5, '2024-03-24'], [6, '2024-04-23'], [7, null],
  ]
  for (const [stage, dueDay] of steps) {
    schedule = nextReview(schedule, day, false)
    assert.deepEqual(schedule, { stage, dueDay })
    assert.deepEqual(nextReview(schedule, day, false), schedule)
    if (dueDay) {
      assert.deepEqual(nextReview(schedule, addDays(dueDay, -1), false), schedule)
      day = dueDay
    }
  }
  assert.deepEqual(nextReview(schedule, '2025-02-28', false), schedule)
})

test('Learning uses the actual success day for late reviews and resets any stage on a mistake', () => {
  assert.deepEqual(nextReview({ stage: 2, dueDay: '2026-12-01' }, '2026-12-08', false), {
    stage: 3, dueDay: '2026-12-11',
  })
  for (const stage of [1, 2, 3, 4, 5, 6, 7]) {
    assert.deepEqual(nextReview({ stage, dueDay: stage === 7 ? null : '2026-12-11' }, '2026-12-08', true), {
      stage: 2, dueDay: '2026-12-09',
    })
  }
})

test('Learning treats days as local calendar dates across midnight, DST and the end of the year', () => {
  const instant = new Date('2026-12-31T21:05:00Z')
  assert.equal(dayAt(instant, 'UTC'), '2026-12-31')
  assert.equal(dayAt(instant, 'Asia/Yerevan'), '2027-01-01')
  assert.equal(dayAt(new Date('2026-03-08T04:59:00Z'), 'America/New_York'), '2026-03-07')
  assert.equal(dayAt(new Date('2026-03-09T04:00:00Z'), 'America/New_York'), '2026-03-09')
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
})

test('Learning filters due dates and prioritizes limited sessions, while retaining deck order without shuffle', () => {
  const make = (id, stage, dueDay) => ({ id, term: id, definition: id, stage, dueDay })
  const today = '2026-12-08'
  const cards = [
    make('new', 1, null), make('tomorrow', 2, '2026-12-09'), make('learned', 7, null),
    make('today', 4, today), make('late', 2, '2026-12-07'), make('week', 5, '2026-12-15'),
    make('month', 6, '2027-01-07'), make('later', 6, '2027-01-08'),
  ]
  const matches = list => cards.filter(card => inList(card, list, today)).map(card => card.id)
  assert.deepEqual(matches('overdue'), ['late'])
  assert.deepEqual(matches('today'), ['today'])
  assert.deepEqual(matches('tomorrow'), ['tomorrow'])
  assert.deepEqual(matches('week'), ['tomorrow', 'week'])
  assert.deepEqual(matches('month'), ['tomorrow', 'week', 'month'])
  assert.deepEqual(matches('new'), ['new'])
  assert.deepEqual(matches('learned'), ['learned'])
  assert.deepEqual(matches('due'), ['today', 'late'])
  assert.deepEqual(matches('focus'), ['new', 'today', 'late'])
  const select = (target, limit, shuffle = false) => selectCards(cards, target, today, limit, shuffle).map(card => card.id)
  assert.deepEqual(select({ kind: 'list', list: 'all' }, 3), ['new', 'today', 'late'])
  assert.deepEqual(select({ kind: 'list', list: 'all' }, 1, true), ['late'])
  assert.deepEqual(select({ kind: 'stage', stage: 6 }, null), ['month', 'later'])
  assert.deepEqual(select({ kind: 'selection', ids: ['learned', 'new'] }, null), ['new', 'learned'])
})

test('Learning excludes duplicated and ambiguous choices and retains strict spelling in three languages', () => {
  const cards = [
    { id: '1', term: 'House', definition: 'Дом' }, { id: '2', term: 'HOUSE', definition: 'Здание' },
    { id: '3', term: 'Building', definition: 'здание' }, { id: '4', term: 'Home', definition: 'Дом' },
    { id: '5', term: 'Book', definition: ' Книга ' }, { id: '6', term: 'BOOK', definition: 'книга' },
  ]
  assert.deepEqual(choices(cards[0], cards, 1).map(normalize).sort(), ['дом', 'книга'])
  assert.deepEqual(choices(cards[0], cards, 2).map(normalize).sort(), ['book', 'building', 'house'])
  assert.deepEqual(choices(cards[0], [cards[0]], 1), ['Дом'])
  assert.deepEqual(choices(cards[0], cards, 3), [])
  assert.equal(normalize('  ՀԱՅԵՐԵՆ    ԲԱՌ  '), 'հայերեն բառ')
  assert.equal(normalize('  Two  Words '), 'two words')
  assert.equal(normalize('  ЁЖИК '), 'ёжик')
  assert.notEqual(normalize('ежик'), normalize('ёжик'))
  assert.notEqual(normalize('hause'), normalize('house'))
})

test('Learning repeats a wrong card until correct in each of the three sequential exercises', () => {
  let state = initialState([0, 1])
  const attempts = []
  for (let exercise = 1; exercise <= 3; exercise++) {
    assert.equal(state.exercise, exercise)
    const answer = correct => {
      attempts.push({ card: state.round[state.cursor], correct, firstAttempt: !state.retry })
      state = advance(state, correct)
    }
    answer(false)
    answer(true)
    assert.equal(state.retry, true)
    assert.deepEqual(state.round, [0])
    answer(false)
    assert.deepEqual(state.round, [0])
    answer(true)
  }
  assert.equal(state, null)
  assert.deepEqual(score(attempts), { correct: 6, incorrect: 6, firstAccuracy: 50 })
  assert.deepEqual([...new Set(attempts.filter(attempt => !attempt.correct).map(attempt => attempt.card))], [0])
})

test('Learning derives statistics, history activity, streak and forecast from attempts and dues', () => {
  const cards = [{ id: '1', term: 'Term', dueDay: '2026-12-10' }]
  const make = (day, attempts, reviews) => ({ completedAt: new Date(day + 'T10:00:00Z'), attempts, reviews })
  const stats = calculateStatistics(cards, [
    make('2026-12-06', [{ cardId: '1', correct: false, firstAttempt: true }, { cardId: '1', correct: true, firstAttempt: false }],
      [{ fromStage: 1, toStage: 2 }]),
    make('2026-12-07', [{ cardId: '1', correct: true, firstAttempt: true }], [{ fromStage: 6, toStage: 7 }]),
  ], '2026-12-08', 'Asia/Yerevan')
  assert.equal(stats.streak, 2)
  assert.equal(stats.completedSessions, 2)
  assert.equal(stats.recentSessions, 2)
  assert.equal(stats.bestStreak, 2)
  assert.equal(stats.firstAccuracy, 50)
  assert.equal(stats.correct, 2)
  assert.equal(stats.incorrect, 1)
  assert.deepEqual(stats.difficult, [{ id: '1', term: 'Term', errors: 1 }])
  assert.deepEqual(stats.activity, [
    { day: '2026-12-06', reviewed: 1, learned: 0 }, { day: '2026-12-07', reviewed: 1, learned: 1 },
  ])
  assert.equal(stats.forecast.length, 30)
  assert.deepEqual(stats.forecast[1], { day: '2026-12-10', count: 1 })
})
