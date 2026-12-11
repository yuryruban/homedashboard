import { readdir, readFile, writeFile, mkdir, access } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import semver from 'semver'
import ts from 'typescript'
import { CORE_VERSION, manifestSchema } from '../packages/sdk/index.ts'

process.chdir(fileURLToPath(new URL('..', import.meta.url)))
const dirs = (await readdir('modules', { withFileTypes: true }))
  .filter(entry => entry.isDirectory() && !entry.name.startsWith('.'))
  .map(entry => entry.name).sort()
const manifests = new Map()
const ownership = {}
const schema = [await readFile('database/base.prisma', 'utf8'), await readFile('core/backend/core.prisma', 'utf8')]
for (const dir of dirs) {
  const manifest = manifestSchema.parse(JSON.parse(await readFile(`modules/${dir}/manifest.json`, 'utf8')))
  const { id, version, core, requires, optional, routes, extensions } = manifest
  if (id !== dir || !semver.valid(version) || !semver.validRange(core) || !semver.satisfies(CORE_VERSION, core)) {
    throw new Error(`Модуль ${dir}: проверьте идентификатор, версию и совместимость с ядром ${CORE_VERSION}`)
  }
  for (const [dependency, range] of [...Object.entries(requires), ...Object.entries(optional)]) {
    if (dependency === id || !semver.validRange(range) || (dependency in requires && dependency in optional)) {
      throw new Error(`${id}: некорректная зависимость ${dependency}`)
    }
  }
  if (new Set(routes).size !== routes.length || new Set(extensions.map(x => x.id)).size !== extensions.length) {
    throw new Error(`${id}: повтор маршрута или расширения`)
  }
  for (const entry of extensions) {
    if ((!['widget', 'dashboard'].includes(entry.kind) && !entry.route) || (entry.route && !routes.includes(entry.route))) {
      throw new Error(`${id}: расширение ${entry.id} ссылается на неизвестный маршрут`)
    }
  }
  await Promise.all(['backend/index.ts', 'frontend/index.ts', 'contracts.ts'].map(file => access(`modules/${id}/${file}`)))
  const fragment = await readFile(`modules/${id}/schema.prisma`, 'utf8')
  const prefix = id.split('-').map(part => part[0].toUpperCase() + part.slice(1)).join('')
  ownership[id] = [...fragment.matchAll(/^model\s+(\w+)\s*\{([^}]+)\}/gm)].map(([, name, body]) => {
    if (!name.startsWith(prefix) || name === prefix || !body.includes(`@@map("${id.replaceAll('-', '_')}_`)) {
      throw new Error(`${id}: модель ${name} должна использовать префикс модуля в имени и @@map`)
    }
    return name[0].toLowerCase() + name.slice(1)
  })
  await checkImports(`modules/${id}`, id)
  schema.push(fragment)
  manifests.set(id, manifest)
}

async function checkImports(root, id) {
  const path = await import('node:path')
  const files = await readdir(root, { recursive: true })
  for (const entry of files.filter(file => !file.startsWith('tests/') && /\.[cm]?[jt]sx?$/.test(file))) {
    const sourcePath = path.join(root, entry)
    const source = ts.createSourceFile(sourcePath, await readFile(sourcePath, 'utf8'), ts.ScriptTarget.Latest, true)
    function visit(node) {
      const specifier = ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
          (ts.isIdentifier(node.expression) && node.expression.text === 'require'))
          ? node.arguments[0] : undefined
      if (specifier && (ts.isStringLiteral(specifier) || ts.isNoSubstitutionTemplateLiteral(specifier)) && specifier.text.startsWith('.')) {
        const target = path.normalize(path.join(path.dirname(sourcePath), specifier.text))
        const match = /^modules\/([^/]+)\/(.+)$/.exec(target)
        if (match && match[1] !== id && !/^contracts(?:\.[cm]?tsx?)?$/.test(match[2])) {
          throw new Error(`${sourcePath}: межмодульный импорт разрешён только из contracts.ts`)
        }
        if (/^(apps|core\/generated)\//.test(target)) throw new Error(`${sourcePath}: импорт уровня композиции запрещён`)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
}

const building = new Set()
const built = new Set()
function visit(id) {
  if (built.has(id)) return
  if (building.has(id)) throw new Error(`Цикл зависимостей: ${[...building, id].join(' → ')}`)
  building.add(id)
  const { requires, optional, enabledByDefault } = manifests.get(id)
  for (const [dependency, range] of Object.entries({ ...requires, ...optional })) {
    const target = manifests.get(dependency)
    const compatible = target && semver.satisfies(target.version, range)
    if (!compatible && dependency in requires) throw new Error(`${id}: требуется ${dependency}@${range}`)
    if (compatible) visit(dependency)
    if (enabledByDefault && dependency in requires && !target.enabledByDefault) {
      throw new Error(`${id}: зависимость ${dependency} тоже должна включаться по умолчанию`)
    }
  }
  building.delete(id)
  built.add(id)
}
for (const id of dirs) visit(id)

await mkdir('core/generated', { recursive: true })
async function writeChanged(file, value) {
  const previous = await readFile(file, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (previous !== value) await writeFile(file, value)
}
const banner = '// Generated by scripts/assemble.mjs.\n'
await Promise.all([
  writeChanged('database/schema.prisma', schema.join('\n')),
  writeChanged('core/generated/backend.ts', banner
    + [...built].map((id, i) => `import { backend as module${i} } from '../../modules/${id}/backend'`).join('\n')
    + `\nexport const moduleBackends = {${[...built].map((id, i) => `'${id}': module${i}`).join(', ')}}\n`),
  writeChanged('core/generated/manifests.ts', banner + `import type { Manifest } from '../../packages/sdk'\nexport const manifests: Manifest[] = ${JSON.stringify([...manifests.values()], null, 2)}\nexport const ownership: Record<string, readonly string[]> = ${JSON.stringify(ownership)}\n`),
  writeChanged('core/generated/frontend.ts', banner
    + 'export const moduleFrontends = {\n'
    + dirs.map(id => `  '${id}': () => import('../../modules/${id}/frontend'),`).join('\n') + '\n}\n'),
])
