const assert = require('node:assert/strict')
const test = require('node:test')
const { randomUUID } = require('node:crypto')
const { setTimeout: wait } = require('node:timers/promises')
const base = process.env.TEST_BASE_URL
const origin = process.env.TEST_ORIGIN ?? base
const password = process.env.TEST_PASSWORD
const api = 'modules/tasks'
const iso = timestamp => new Date(timestamp).toISOString()
let session, csrf

async function http(path, method = 'GET', value, status = 200, extra = {}) {
  const response = await fetch(`${base}/api/${path}`, {
    method,
    headers: {
      ...(session ? { Cookie: session } : {}),
      ...(method !== 'GET' ? { Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf ?? '' } : {}),
      ...extra,
    },
    body: method === 'GET' ? undefined : JSON.stringify(value ?? {}),
  })
  assert.equal(response.headers.get('cache-control'), 'no-store')
  const body = response.status === 204 ? undefined : await response.json()
  assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(body)}`)
  if (path === 'auth/login') {
    session = response.headers.get('set-cookie').split(';')[0]
    csrf = body.csrf
  }
  return body
}
async function until(check) {
  const deadline = Date.now() + 12000
  do {
    const result = await check()
    if (result) return result
    await wait(250)
  } while (Date.now() < deadline)
  assert.fail('Фоновая операция не завершилась за 12 секунд')
}

test('Tasks HTTP, data, recurrence, reminders and lifecycle', { timeout: 55000 }, async () => {
  assert.ok(base && password, 'Укажите TEST_BASE_URL и TEST_PASSWORD для изолированного приложения')
  const created = []
  const create = async data => {
    const task = await http(api, 'POST', data, 201)
    created.push(task.id)
    return task
  }
  const enable = enabled => http('system/modules/tasks', 'PUT', { enabled })
  await http(api, 'GET', undefined, 401)
  await http('auth/login', 'POST', { password })
  await enable(false)
  await http(api, 'GET', undefined, 404)
  const active = await enable(true)
  assert.equal(active.extensions.filter(item => item.module === 'tasks' && item.kind === 'widget').length, 5)
  assert.ok(active.extensions.some(item => item.module === 'tasks' && item.kind === 'search'))
  await http(api, 'POST', { title: 'CSRF' }, 403, { 'X-CSRF-Token': 'bad' })
  await http(api, 'POST', { title: ' ' }, 400)
  assert.ok((await http('system/openapi.json')).paths['/api/modules/tasks'])
  const initial = (await http(api + '/preferences')).settings
  const listId = randomUUID()
  const statusId = randomUUID()
  const tag = randomUUID()
  const prefix = `Check ${randomUUID()}`
  const search = (extra = '') => http(api + '?q=' + encodeURIComponent(prefix) + extra)
  const baseline = await http(api + '/statistics')
  try {
    const settings = { ...initial,
      statuses: [...initial.statuses, { id: statusId, name: 'Проверка', color: '#168332', archived: false }],
      lists: [...initial.lists, { id: listId, name: 'Проверка', color: '#4866be', archived: false, icon: 'folder' }],
      tags: [...initial.tags, { id: tag, name: 'Проверка', color: '#ad5429', archived: false }],
    }
    await http(api + '/preferences', 'PUT', settings)
    const first = await create({ title: prefix + ' inbox' })
    assert.equal(first.statusId, settings.defaultStatus)
    assert.equal(first.listId, null)
    assert.ok((await search('&view=inbox')).tasks.some(task => task.id === first.id))
    await http(`${api}/${first.id}`, 'PUT', { statusId: randomUUID() }, 400)
    const target = await create({ title: prefix + ' target', listId, tagIds: [tag], priority: 4 })
    await http(`${api}/${target.id}/move`, 'PUT', { targetId: first.id, statusId, day: '2026-12-10' })
    const ordered = (await search('&sort=manual')).tasks
    assert.deepEqual(ordered.map(task => task.id), [target.id, first.id])
    assert.equal((await search(`&tag=${tag}&priority=4&list=${listId}&status=${statusId}&from=2026-12-10&to=2026-12-10`)).tasks[0].id, target.id)
    assert.equal((await search('&limit=1')).more, true)
    assert.equal((await search('&limit=1&offset=1')).tasks.length, 1)
    const rich = await http(`${api}/${first.id}`, 'PUT', {
      revision: first.revision, description: '**Markdown**', priority: 3, listId, duration: 25,
      checklist: [{ id: randomUUID(), title: 'Check', done: true }],
      links: [{ title: 'Reference', url: 'https://example.org/' }],
      external: [{ module: 'calendar', type: 'event', id: 'externally-owned' }],
    })
    assert.equal(rich.description, '**Markdown**')
    await http(`${api}/${first.id}`, 'PUT', { revision: first.revision, title: 'Stale' }, 409)
    const child = await create({ title: prefix + ' child', parentId: first.id })
    await http(`${api}/${first.id}`, 'PUT', { parentId: child.id }, 400)
    assert.equal((await http(`${api}/${first.id}`)).children[0].id, child.id)

    const content = Buffer.alloc(25000, 65)
    const files = `${api}/${first.id}/attachments`
    await http(files, 'POST', { name: 'script.html', size: 4, mime: 'text/html' }, 400)
    const file = await http(files, 'POST', { name: 'notes.txt', size: content.length, mime: 'text/plain' }, 201)
    const chunk = { offset: 0, data: content.subarray(0, 22000).toString('base64') }
    const upload = `${files}/${file.id}`
    await http(upload, 'GET', undefined, 404)
    assert.deepEqual(await http(upload, 'PUT', chunk), { received: 22000, complete: false })
    assert.deepEqual(await http(upload, 'PUT', chunk), { received: 22000, complete: false })
    await http(upload, 'PUT', { offset: 22000, data: content.subarray(22000).toString('base64') })
    assert.equal((await http(upload)).data, content.toString('base64'))
    const copied = await http(`${api}/${first.id}/duplicate`, 'POST', {}, 201)
    created.push(copied.id)
    assert.equal(copied.checklist[0].done, false)
    assert.equal(copied.attachments.length, 1)
    await http(upload, 'DELETE', {}, 204)
    await http(upload, 'GET', undefined, 404)
    await http(`${api}/${copied.id}/archive`, 'PUT', { archived: true })
    assert.ok((await search('&view=archive')).tasks.some(task => task.id === copied.id))
    await http(`${api}/${copied.id}/archive`, 'PUT', { archived: false })

    const completion = await create({ title: prefix + ' completion', recurrence: { frequency: 'daily', mode: 'completion' } })
    const responses = await Promise.all(Array.from({ length: 15 }, () => http(`${api}/${completion.id}/complete`, 'PUT')))
    assert.ok(responses.every(task => task.successorId === responses[0].successorId))
    const successor = await http(`${api}/${responses[0].successorId}`)
    created.push(successor.id)
    assert.equal(successor.predecessorId, completion.id)
    assert.ok(Date.parse(successor.dueAt) > Date.now())
    await http(`${api}/${completion.id}`, 'PUT', { statusId: 'todo' })
    assert.equal((await http(`${api}/${completion.id}/complete`, 'PUT')).successorId, successor.id)
    assert.ok((await search('&view=completed')).tasks.some(task => task.id === completion.id))
    const stats = await http(api + '/statistics')
    assert.equal(stats.day, baseline.day + 1)
    assert.equal(stats.week, baseline.week + 1)
    assert.equal(stats.month, baseline.month + 1)

    const now = Date.now()
    const planned = await create({
      title: prefix + ' scheduled', dueAt: iso(now - 86400000 + 3500),
      recurrence: { frequency: 'daily', mode: 'schedule' },
    })
    const dueAt = iso(now + 3800)
    const reminder = await create({
      title: prefix + ' reminder', dueAt,
      reminders: [{ id: randomUUID(), kind: 'absolute', at: dueAt }, { id: randomUUID(), kind: 'relative', minutes: 0 }],
    })
    const disabled = await enable(false)
    assert.ok(!disabled.extensions.some(item => item.module === 'tasks'))
    await http(api + '/reminders', 'GET', undefined, 404)
    await http(`${api}/${reminder.id}`, 'PUT', { title: 'Forbidden' }, 404)
    await wait(4800)
    const resumedAt = Date.now()
    await enable(true)
    assert.equal((await http(api + '/preferences')).settings.lists.at(-1).id, listId)
    const generation = await until(async () => {
      const original = await http(`${api}/${planned.id}`)
      return original.successorId
    })
    created.push(generation)
    const generated = await http(`${api}/${generation}`)
    assert.equal(generated.predecessorId, planned.id)
    assert.ok(Date.parse(generated.createdAt) >= resumedAt)
    const received = await until(async () => {
      const reminders = (await http(api + '/reminders')).reminders.filter(item => item.taskId === reminder.id)
      return reminders.length === 2 && reminders
    })
    assert.ok(received.every(item => Date.parse(item.deliveredAt) >= resumedAt))
    await http(`${api}/reminders/${received[0].id}/read`, 'PUT', {}, 204)
    await http(`${api}/reminders/${received[0].id}/read`, 'PUT', {}, 204)
    await http(`${api}/${reminder.id}`, 'PUT', { description: 'Do not redeliver' })
    await wait(3500)
    assert.ok((await http(api + '/reminders')).reminders.filter(item => item.taskId === reminder.id).length === 1)
    assert.ok((await http(api + '/reminders')).reminders.some(item => item.id === received[1].id))
    assert.equal((await search()).tasks.filter(task => task.predecessorId === planned.id).length, 1)
    await http(`${api}/${first.id}`, 'DELETE', {}, 204)
    created.splice(created.indexOf(first.id), 1)
    assert.equal((await http(`${api}/${child.id}`)).parentId, null)
    await http(`${api}/${first.id}`, 'GET', undefined, 404)
  } finally {
    await enable(true)
    for (const id of created.reverse()) await http(`${api}/${id}`, 'DELETE', {}, 204)
    const current = (await http(api + '/preferences')).settings
    for (const key of ['statuses', 'lists', 'tags']) {
      current[key] = current[key].map(item => initial[key].some(original => original.id === item.id) ? item : { ...item, archived: true })
    }
    await http(api + '/preferences', 'PUT', current)
    await enable(false)
  }
})
