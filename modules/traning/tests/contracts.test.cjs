const assert = require('node:assert/strict')
const test = require('node:test')
const { randomUUID } = require('node:crypto')
const { workoutCompleted, workout, settings, defaults, measurement } = require('../../../apps/backend/dist/modules/traning/contracts')
const { calculate, localDate, fromLocal, addDays, startWeek, resultMetrics, records, weightProgress } =
  require('../../../apps/backend/dist/modules/traning/calculations')
const { seed } = require('../../../apps/backend/dist/modules/traning/backend/seed')
const { enrichExercise } = require('../../../apps/backend/dist/modules/traning/backend/catalog-data')

test('training catalog has unique entries for all supplied sports and valid versioned contracts', () => {
  assert.equal(settings.safeParse(defaults).success, true)
  assert.equal(workoutCompleted.version, 1)
  assert.equal(workoutCompleted.payload.safeParse({ id: randomUUID(), records: [], notify: true }).success, true)
  assert.equal(new Set(seed.map(value => value.id)).size, seed.length)
  assert.equal(new Set(seed.map(value => value.sport)).size, 7)
  assert.ok(seed.length >= 60)
  assert.ok(seed.every(value => value.technique && value.mistakes))
})

test('seed classification preserves explicitly edited primary muscles', () => {
  const sprintDrill = seed.find(value => value.name === 'Бег с высоким подниманием бедра')
  assert.deepEqual(enrichExercise(sprintDrill).primary, ['Сгибатели бедра'])
  assert.deepEqual(enrichExercise({ ...sprintDrill, primaryCustomized: true }).primary, ['Ноги'])
})

test('measurements are optional and formulas use age on the measurement date', () => {
  const value = { id: randomUUID(), day: '2026-03-01', birth: '1990-03-02', sex: 'male',
    height: 180, weight: 80, fat: 20, activity: 'medium', goal: 'lose' }
  assert.deepEqual(calculate(measurement.parse(value)), {
    bmi: 24.7, bmr: 1755, tdee: 2720, calories: 2448, protein: 122, lipids: 82, carbs: 306, fatMass: 16, lean: 64,
  })
  assert.equal(calculate({ id: value.id, day: value.day }).calories, null)
  assert.equal(calculate({ ...value, birth: '2015-01-01' }).bmr, null)
  assert.equal(measurement.safeParse({ ...value, muscle: 100 }).success, false)
  assert.equal(weightProgress(80, 75, 70), 50)
  assert.equal(weightProgress(60, 78, 70), 100)
})

test('calendars preserve wall time across dates, time zones and DST', () => {
  assert.equal(fromLocal('2026-12-08T12:45', 'Asia/Yerevan'), '2026-12-08T08:45:00.000Z')
  assert.equal(localDate('2026-12-08T22:45:00Z', 'Asia/Yerevan', true), '2026-12-09T02:45')
  assert.equal(addDays('2028-02-28', 2), '2028-03-01')
  assert.equal(startWeek('2026-12-13', true), '2026-12-07')
  assert.equal(startWeek('2026-12-13', false), '2026-12-13')
  assert.throws(() => fromLocal('2026-03-08T02:30', 'America/New_York'))
  assert.equal(fromLocal('2026-03-15T08:00', 'America/New_York'), '2026-03-15T12:00:00.000Z')
})

test('strength volume includes set overrides and records survive catalog edits', () => {
  const item = { id: randomUUID(), exercise: seed[0], plan: { weight: 50 }, note: '' }
  const result = { itemId: item.id, state: 'done', metrics: { weight: 55 }, sets: [{ reps: 8 }, { weight: 62, reps: 1 }], note: '' }
  const base = { id: randomUUID(), name: 'Силовая', description: '', note: '', sport: 'strength', minutes: 40,
    startsAt: '2026-12-03T10:00:00Z', endsAt: '2026-12-03T10:40:00Z', finishedAt: '2026-12-03T10:40:00Z',
    status: 'completed', revision: 1, elapsed: 2400, feeling: '', items: [item], results: [result] }
  assert.equal(workout.safeParse(base).success, true)
  assert.equal(workout.safeParse({ ...base, items: [] }).success, false)
  assert.equal(resultMetrics(result).volume, 502)
  assert.equal(resultMetrics(result).oneRm, 69.7)
  const later = { ...base, id: randomUUID(), startsAt: '2026-12-04T10:00:00Z', endsAt: '2026-12-04T10:40:00Z',
    items: [{ ...item, exercise: { ...item.exercise, name: 'Новое название' } }] }
  assert.deepEqual(records(later, [base]), [])
  assert.ok(records({ ...later, results: [{ ...result, metrics: { weight: 65 } }] }, [base]).some(value => value.includes('65 кг')))
})
