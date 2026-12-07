import { spawn } from 'node:child_process'

const children = new Set()
function run(args) {
  const process = spawn('pnpm', args, { stdio: 'inherit' })
  children.add(process)
  process.once('exit', () => children.delete(process))
  return process
}
function result(process) {
  return new Promise((resolve, reject) => {
    process.once('error', reject)
    process.once('exit', code => resolve(code ?? 1))
  })
}
const stop = () => children.forEach(child => child.kill())
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
if (await result(run(['prepare:code'])) || await result(run(['--filter', '@dashboard/backend', 'build']))) {
  process.exitCode = 1
} else {
  const watchers = [
    run(['exec', 'tsc', '-p', 'apps/backend', '--watch', '--preserveWatchOutput']),
    run(['--filter', '@dashboard/backend', 'dev']),
    run(['--filter', '@dashboard/frontend', 'dev']),
  ]
  process.exitCode = await Promise.race(watchers.map(result))
  stop()
}
