import { createInterface } from 'node:readline/promises'
import { stdin, stderr } from 'node:process'
import { Writable } from 'node:stream'
import passwordApi from '../packages/sdk/password.cjs'

const hidden = new Writable({ write(_chunk, _encoding, done) { done() } })
const input = createInterface({ input: stdin, output: hidden, terminal: Boolean(stdin.isTTY) })
if (stdin.isTTY) stderr.write('Пароль: ')
try {
  const password = stdin.isTTY
    ? await input.question('')
    : (await input[Symbol.asyncIterator]().next()).value
  if (stdin.isTTY) stderr.write('\n')
  if (!password || password.length < 12 || Buffer.byteLength(password) > 1024) {
    throw new Error('Пароль должен содержать от 12 символов до 1024 байт')
  }
  console.log(await passwordApi.hashPassword(password))
} finally { input.close() }
