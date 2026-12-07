const assert = require('node:assert/strict')
const test = require('node:test')
const { refreshed } = require('../../../apps/backend/dist/modules/__MODULE_ID__/contracts')

test('__MODULE_ID__ validates its versioned event contract', () => {
  assert.equal(refreshed.version, 1)
  assert.equal(refreshed.payload.safeParse({ count: 0 }).success, true)
  assert.equal(refreshed.payload.safeParse({ count: -1 }).success, false)
})
