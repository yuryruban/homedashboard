const assert = require('node:assert/strict')
const test = require('node:test')
const { randomUUID } = require('node:crypto')
const {
  defaults, recurrenceRule, taskCreate, taskMove, taskQuery, taskSettings, taskUpdate, tasksService,
  tasksCreated, tasksUpdated, tasksCompleted, tasksDeleted, tasksStatusChanged, tasksReminderDue,
} = require('../../../apps/backend/dist/modules/tasks/contracts')

test('task creation requires only a title and validates optional fields', () => {
  assert.deepEqual(taskCreate.parse({ title: '  Задача ' }), { title: 'Задача' })
  for (const input of [
    {}, { title: ' ' }, { title: 'Example', priority: 5 }, { title: 'Example', listId: 'x' },
    { title: 'Example', dueAt: '2026-12-10' }, { title: 'Example', duration: 0 },
    { title: 'Example', tagIds: Array(2).fill(randomUUID()) },
    { title: 'Example', links: [{ title: 'Link', url: 'javascript:alert(0)' }] },
    { title: 'Example', links: [{ title: 'Link', url: 'https://secret@example.org/' }] },
    { title: 'Example', external: [{ module: 'Tasks!', type: 'item', id: '1' }] },
    { title: 'Example', reminders: [{ id: randomUUID(), kind: 'relative', minutes: -1 }] },
  ]) assert.equal(taskCreate.safeParse(input).success, false, JSON.stringify(input))
  assert.equal(taskCreate.safeParse({ title: 'Example', external: [{ module: 'calendar', type: 'event', id: 'external-1' }] }).success, true)
  assert.equal(taskUpdate.safeParse({ dueAt: null, revision: 2 }).success, true)
  assert.equal(taskUpdate.safeParse({ revision: 0 }).success, false)
  assert.equal(taskMove.safeParse({}).success, false)
  assert.equal(taskMove.safeParse({ listId: null }).success, true)
  assert.equal(taskMove.safeParse({ day: '2026-02-29' }).success, false)
  assert.equal(taskQuery.parse({ priority: '0' }).priority, 0)
})

test('settings preserve standard statuses and validate a usable default', () => {
  assert.deepEqual(taskSettings.parse(defaults), defaults)
  assert.equal(taskSettings.safeParse({ ...defaults, defaultStatus: 'done' }).success, false)
  assert.equal(taskSettings.safeParse({ ...defaults, statuses: defaults.statuses.slice(1) }).success, false)
  assert.equal(taskSettings.safeParse({
    ...defaults, statuses: [...defaults.statuses, { ...defaults.statuses[0], archived: true }],
  }).success, false)
  assert.equal(recurrenceRule.safeParse({ frequency: 'custom', mode: 'schedule', unit: 'months', weekdays: [3] }).success, false)
})

test('public service and events use version one with validated payloads', () => {
  assert.deepEqual(tasksService, { key: 'tasks.tasks', version: 1 })
  const change = { id: randomUUID(), revision: 1, statusId: 'done', at: '2026-12-07T09:00:00Z' }
  for (const [contract, name] of [
    [tasksCreated, 'created'], [tasksUpdated, 'updated'], [tasksCompleted, 'completed'], [tasksDeleted, 'deleted'],
  ]) {
    assert.deepEqual([contract.name, contract.version], [`tasks.${name}`, 1])
    assert.deepEqual(contract.payload.parse(change), change)
    assert.equal(contract.payload.safeParse({ ...change, id: 'bad' }).success, false)
  }
  assert.equal(tasksStatusChanged.name, 'tasks.status_changed')
  assert.equal(tasksStatusChanged.version, 1)
  assert.equal(tasksStatusChanged.payload.safeParse(change).success, false)
  assert.equal(tasksStatusChanged.payload.parse({ ...change, previousStatusId: 'todo' }).previousStatusId, 'todo')
  assert.equal(tasksReminderDue.name, 'tasks.reminder_due')
  assert.equal(tasksReminderDue.version, 1)
  assert.equal(tasksReminderDue.payload.safeParse({ id: randomUUID(), taskId: change.id, dueAt: change.at }).success, true)
})
