import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const id = process.argv[2]
if (process.argv.length !== 3 || !id || !/^[a-z][a-z0-9-]{1,39}$/.test(id) || id.endsWith('-') || id.includes('--')) {
  console.error('Использование: pnpm module:create <module-id> (например, reading-list)')
  process.exit(2)
}
process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const target = `modules/${id}`
try { await mkdir(target) }
catch (error) {
  if (error.code !== 'EEXIST') throw error
  console.error(`Модуль ${id} уже существует`)
  process.exit(1)
}
await cp('scripts/module-template', target, { recursive: true })
const model = id.split('-').map(part => part[0].toUpperCase() + part.slice(1)).join('')
for (const entry of await readdir(target, { withFileTypes: true, recursive: true })) {
  if (!entry.isFile()) continue
  const file = `${entry.parentPath}/${entry.name}`
  const content = await readFile(file, 'utf8')
  await writeFile(file, content.replaceAll('__MODULE_ID__', id)
    .replaceAll('__MODEL__', model).replaceAll('__DELEGATE__', model[0].toLowerCase() + model.slice(1))
    .replaceAll('__TABLE__', id.replaceAll('-', '_')))
}
console.log(`Создан ${target}. Проверьте манифест и добавьте миграцию через pnpm db:migration:create --name ${id}.`)
