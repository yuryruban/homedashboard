import { importFile } from '../contracts'
import type { CardInput } from '../contracts'
import type { Runtime } from '../../../packages/ui/runtime'

function readCsv(source: string): string[][] {
  const rows: string[][] = []
  let row: string[] = []
  let field = ''
  let state: 'start' | 'quoted' | 'closed' | 'plain' = 'start'
  const push = () => {
    row.push(field)
    field = ''
    state = 'start'
  }
  const invalid = () => new Error('Некорректный CSV, запись ' + (rows.length + 1))
  for (let index = 0; index < source.length; index++) {
    const char = source[index]
    if (state === 'quoted') {
      if (char !== '"') field += char
      else if (source[index + 1] === '"') { field += '"'; index++ }
      else state = 'closed'
      continue
    }
    if (char === '\r' || char === '\n') {
      if (char === '\r' && source[index + 1] === '\n') index++
      push()
      if (row.length > 1 || row[0].trim()) rows.push(row)
      row = []
    } else if (char === ',') push()
    else if (char === '"' && state === 'start') state = 'quoted'
    else {
      if (state === 'closed' || char === '"') throw invalid()
      field += char
      state = 'plain'
    }
  }
  if (state === 'quoted') throw invalid()
  push()
  if (row.length > 1 || row[0].trim()) rows.push(row)
  return rows
}

export function parseCards(source: string, format: 'csv' | 'json'): CardInput[] {
  const text = source.replace(/^\uFEFF/, '')
  let data: unknown
  if (format === 'json') {
    try { data = JSON.parse(text) }
    catch { throw new Error('Не удалось прочитать JSON') }
  } else {
    const [header, ...rows] = readCsv(text)
    if (!header || header.length !== 2 || header[0].trim().toLowerCase() !== 'term' ||
        header[1].trim().toLowerCase() !== 'definition') throw new Error('CSV должен начинаться со строки term,definition')
    data = rows.map(([term, definition, ...rest], index) => {
      if (rest.length || definition === undefined) throw new Error('Ожидаются два столбца в записи ' + (index + 2))
      return { term, definition }
    })
  }
  const parsed = importFile.safeParse(data)
  if (!parsed.success) {
    const index = parsed.error.issues[0].path[0]
    throw new Error(typeof index === 'number' ? 'Проверьте термин и определение в карточке ' + (index + 1)
      : 'Файл должен содержать хотя бы одну карточку')
  }
  return parsed.data
}

export function serializeCards(cards: CardInput[], format: 'csv' | 'json') {
  const values = cards.map(({ term, definition }) => ({ term, definition }))
  if (format === 'json') return JSON.stringify(values, null, 2)
  const quote = (value: string) => '"' + value.replaceAll('"', '""') + '"'
  return '\uFEFFterm,definition\r\n' + values.map(card => [quote(card.term), quote(card.definition)].join(',')).join('\r\n')
}
export function exportCards(cards: CardInput[], filename: string, format: 'csv' | 'json') {
  const url = URL.createObjectURL(new Blob([serializeCards(cards, format)],
    { type: format === 'csv' ? 'text/csv;charset=utf-8' : 'application/json' }))
  const link = document.createElement('a')
  link.href = url
  link.download = filename.replace(/[<>:"/\\|?*]/g, '_') + '.' + format
  link.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function importBatches(cards: CardInput[], makeId = () => crypto.randomUUID()) {
  const encoder = new TextEncoder()
  const batches: (CardInput & { id: string })[][] = []
  let batch: (typeof batches)[number] = []
  let bytes = 12
  for (const card of cards) {
    const item = { ...card, id: makeId() }
    const size = encoder.encode(JSON.stringify(item)).length + 1
    if (bytes + size > 30000 && batch.length) {
      batches.push(batch)
      batch = []
      bytes = 12
    }
    batch.push(item)
    bytes += size
  }
  if (batch.length) batches.push(batch)
  return batches
}

export async function sendBatches(runtime: Runtime, path: string, batches: ReturnType<typeof importBatches>) {
  for (const cards of batches) await runtime.request(path, 'POST', { cards })
}
