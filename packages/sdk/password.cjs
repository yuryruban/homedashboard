const { argon2, randomBytes, timingSafeEqual } = require('node:crypto')
const { promisify } = require('node:util')
const derive = promisify(argon2)

async function hashPassword(password) {
  const nonce = randomBytes(16)
  const tag = await derive('argon2id', {
    message: Buffer.from(password), nonce, parallelism: 1, memory: 65536, passes: 3, tagLength: 32,
  })
  return `$argon2id$v=19$m=65536,t=3,p=1$${unpadded(nonce)}$${unpadded(tag)}`
}
function unpadded(value) { return value.toString('base64').replace(/=+$/, '') }

function parsePasswordHash(encoded) {
  const match = /^\$argon2id\$v=19\$m=(\d+),t=(\d+),p=(\d+)\$([A-Za-z0-9+/]+)\$([A-Za-z0-9+/]+)$/.exec(encoded)
  if (!match) throw new Error('Некорректный формат Argon2id-хеша')
  const memory = Number(match[1])
  const passes = Number(match[2])
  const parallelism = Number(match[3])
  const nonce = Buffer.from(match[4], 'base64')
  const tag = Buffer.from(match[5], 'base64')
  if (memory < 19456 || memory > 262144 || passes < 2 || passes > 10 ||
      parallelism < 1 || parallelism > 8 || nonce.length < 16 || nonce.length > 64 ||
      tag.length < 16 || tag.length > 64 || unpadded(nonce) !== match[4] || unpadded(tag) !== match[5]) {
    throw new Error('Параметры Argon2id-хеша вне допустимого диапазона')
  }
  return async password => {
    const actual = await derive('argon2id', {
      message: Buffer.from(password), nonce, memory, passes, parallelism, tagLength: tag.length,
    })
    return timingSafeEqual(actual, tag)
  }
}

module.exports = { hashPassword, parsePasswordHash }
