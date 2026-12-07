const assert = require('node:assert/strict')
const test = require('node:test')
const { recurrenceRule } = require('../../../apps/backend/dist/modules/tasks/contracts')
const { addDays, fromLocal, localDay, nextOccurrence, shiftLocal, weekOf } = require('../../../apps/backend/dist/modules/tasks/dates')

test('system-zone date bounds and DST transitions keep local scheduling semantics', () => {
  assert.equal(localDay('2026-12-07T21:00:00Z', 'Asia/Yerevan'), '2026-12-08')
  assert.equal(weekOf('2026-12-06', 1), '2026-11-30')
  assert.equal(weekOf('2026-12-06', 0), '2026-12-06')
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  const zone = 'America/New_York'
  assert.equal(fromLocal('2026-03-08T02:30', zone).toISOString(), '2026-03-08T07:30:00.000Z')
  assert.equal(fromLocal('2026-11-01T01:30', zone).toISOString(), '2026-11-01T05:30:00.000Z')
  const day = fromLocal('2026-03-07T09:00', zone)
  const next = nextOccurrence(recurrenceRule.parse({ frequency: 'daily', mode: 'schedule' }), day, day, zone)
  assert.equal(next.toISOString(), '2026-03-08T13:00:00.000Z')
  assert.equal(shiftLocal(fromLocal('2026-03-07T16:00', zone), day, next, zone).toISOString(), '2026-03-08T20:00:00.000Z')
})

test('frequency variants preserve their anchors and weekday constraints', () => {
  const check = (frequency, base, expected, overrides = {}, previous = base) => {
    const rule = recurrenceRule.parse({ frequency, mode: 'schedule', ...overrides })
    const from = fromLocal(previous + 'T09:00', 'UTC')
    const anchor = fromLocal(base + 'T09:00', 'UTC')
    assert.equal(nextOccurrence(rule, from, anchor, 'UTC').toISOString(), expected + 'T09:00:00.000Z')
  }
  check('weekly', '2026-12-04', '2026-12-11')
  check('workdays', '2026-12-04', '2026-12-07')
  check('monthly', '2026-01-31', '2026-02-28')
  check('monthly', '2026-01-31', '2026-03-31', {}, '2026-02-28')
  check('yearly', '2024-02-29', '2028-02-29', {}, '2027-02-28')
  check('custom', '2026-12-07', '2026-12-10', { interval: 2, weekdays: [4] })
  check('custom', '2026-12-07', '2026-12-09', { interval: 2, unit: 'weeks', weekdays: [1, 3] })
  check('custom', '2026-12-07', '2026-12-21', { interval: 2, unit: 'weeks', weekdays: [1, 3] }, '2026-12-09')
  check('custom', '2026-01-31', '2026-04-30', { interval: 3, unit: 'months' })
})
