const assert = require('node:assert/strict')
const test = require('node:test')
const { hashPassword, parsePasswordHash } = require('../packages/sdk/password.cjs')
const { menuSchema, widgetsSchema } = require('../apps/backend/dist/packages/sdk/system')

test('Argon2id helper verifies PHC hashes and rejects invalid parameters', async () => {
  const password = 'local test password only'
  const hash = await hashPassword(password)
  assert.match(hash, /^\$argon2id\$v=19\$/)
  const verify = parsePasswordHash(hash)
  assert.equal(await verify(password), true)
  assert.equal(await verify('different password'), false)
  assert.throws(() => parsePasswordHash(hash.replace('m=65536', 'm=1')))
})

test('settings contracts restrict malformed payloads', () => {
  assert.ok(menuSchema.safeParse([]).success)
  assert.equal(menuSchema.safeParse([{ target: 'javascript:alert(1)' }]).success, false)
  assert.equal(widgetsSchema.safeParse([{ key: 'a', visible: 'yes' }]).success, false)
})
