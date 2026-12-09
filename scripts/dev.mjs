import { spawn } from 'node:child_process'
import { copyFile, mkdir } from 'node:fs/promises'

const children = new Set()
let stopping = false
function stop() {
  stopping = true
  for (const child of children) child.kill()
}
process.on('SIGINT', stop)
process.on('SIGTERM', stop)

function run(args, cwd = '.') {
  const child = spawn(process.execPath, args, { cwd, stdio: 'inherit' })
  children.add(child)
  return new Promise((resolve, reject) => {
    child.once('error', reject)
    child.once('close', code => {
      children.delete(child)
      if (code === 0 || stopping) resolve()
      else reject(new Error(args.join(' ') + ' exited with code ' + code))
    })
  })
}

const tsc = 'node_modules/typescript/bin/tsc'
try {
  await run(['--disable-warning=MODULE_TYPELESS_PACKAGE_JSON', 'scripts/assemble.mjs'])
  if (!stopping) await run(['node_modules/prisma/build/index.js', 'generate'])
  if (!stopping) await run([tsc, '-p', 'apps/backend'])
  if (!stopping) {
    await mkdir('apps/backend/dist/packages/sdk', { recursive: true })
    await copyFile('packages/sdk/password.cjs', 'apps/backend/dist/packages/sdk/password.cjs')
    await Promise.race([
      run([tsc, '-p', 'apps/backend', '--watch', '--preserveWatchOutput']),
      run(['--watch', 'dist/apps/backend/src/main.js'], 'apps/backend'),
      run(['node_modules/vite/bin/vite.js', '--host', '127.0.0.1'], 'apps/frontend'),
    ])
  }
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
} finally {
  stop()
}
