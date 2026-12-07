const assert = require('node:assert/strict')
const test = require('node:test')
const { randomUUID } = require('node:crypto')

const base = process.env.TEST_BASE_URL
const origin = process.env.TEST_ORIGIN ?? base
const password = process.env.TEST_PASSWORD
const secure = origin?.startsWith('https:')
let session
let csrf
async function http(path, { method = 'GET', data, authenticated = true, headers = {}, status } = {}) {
  const result = await fetch(`${base}/api/${path}`, {
    method,
    headers: {
      ...(authenticated && session ? { Cookie: session } : {}),
      ...(method !== 'GET' ? { 'Content-Type': 'application/json', Origin: origin, 'X-CSRF-Token': csrf ?? '' } : {}),
      ...headers,
    },
    body: method === 'GET' ? undefined : JSON.stringify(data ?? {}),
  })
  assert.equal(result.headers.get('cache-control'), 'no-store')
  const body = result.status === 204 ? null : await result.json()
  if (status !== undefined) assert.equal(result.status, status, `${method} ${path}: ${JSON.stringify(body)}`)
  return { result, body }
}
const api = 'modules/example/notes'
const put = (path, data, status = 200) => http(path, { method: 'PUT', data, status })

test('HTTP authentication, module lifecycle, settings, CRUD and session revocation', async () => {
  assert.ok(base && password, 'Run against an isolated instance with TEST_BASE_URL and TEST_PASSWORD')
  await http('health', { authenticated: false, status: 200 })
  for (const route of ['auth/session', 'system/catalog', 'system/openapi.json', api]) {
    await http(route, { authenticated: false, status: 401 })
  }
  await http('auth/login', { method: 'POST', data: { password }, headers: { Origin: 'https://foreign.invalid' }, status: 403 })
  await http('auth/login', { method: 'POST', data: { password: 'wrong' }, status: 401 })
  const logged = await http('auth/login', { method: 'POST', data: { password }, status: 200 })
  csrf = logged.body.csrf
  const cookie = logged.result.headers.get('set-cookie')
  assert.match(cookie, /HttpOnly/i)
  assert.match(cookie, /SameSite=Strict/i)
  if (secure) { assert.match(cookie, /; Secure/i); assert.match(cookie, /^__Host-dashboard=/) }
  session = cookie.split(';')[0]

  await http('auth/session', { status: 200 })
  await http(api, { method: 'POST', data: { title: 'CSRF', body: '' }, headers: { 'X-CSRF-Token': 'invalid' }, status: 403 })
  const spec = (await http('system/openapi.json', { status: 200 })).body
  assert.ok(spec.paths['/api/modules/example/notes'])
  const note = (await http(api, { method: 'POST', data: { title: 'Temporary verification note', body: '<b>Text</b>' }, status: 201 })).body
  const updated = (await put(`${api}/${note.id}`, { title: 'Updated', body: 'Data' })).body
  assert.equal(updated.title, 'Updated')
  assert.equal((await http(`${api}?q=updated&limit=1&offset=0`, { status: 200 })).body[0].id, note.id)
  await http(`${api}?limit=-1`, { status: 400 })
  assert.ok((await http(`${api}/overview`, { status: 200 })).body.count > 0)
  await put(`${api}/preferences`, { recentLimit: 2 })
  const menuPath = 'system/preferences/menu'
  const menu = (await http(menuPath, { status: 200 })).body
  const folder = randomUUID()
  const entry = randomUUID()
  const group = { id: folder, parent: null, label: 'Test', icon: 'folder', kind: 'group', target: '', visible: true, desktop: true, mobile: true }
  const link = { ...group, id: entry, parent: folder, label: 'External', icon: 'link', kind: 'external', target: 'https://example.org', mobile: false }
  await put(menuPath, { revision: menu.revision, value: [group, { ...link, target: 'javascript:alert(1)' }] }, 400)
  await put(menuPath, { revision: menu.revision, value: [{ ...group, parent: folder }] }, 400)
  const saved = (await put(menuPath, { revision: menu.revision, value: [...menu.value, group, link] })).body
  await put(menuPath, { revision: menu.revision, value: [] }, 409)

  const widgetsPath = 'system/preferences/widgets'
  const widgets = (await http(widgetsPath, { status: 200 })).body
  const widget = (await put(widgetsPath, { revision: widgets.revision, value: [{ key: 'example:recent', visible: false }] })).body
  assert.equal(widget.value[0].visible, false)
  const disabled = (await put('system/modules/example', { enabled: false })).body
  assert.ok(!disabled.extensions.some(entry => entry.module === 'example'))
  assert.ok(disabled.installed.some(entry => entry.module === 'example'))
  await http(api, { status: 404 })
  await http(`${api}/${note.id}`, { status: 404 })
  assert.deepEqual((await http(menuPath, { status: 200 })).body, saved)
  assert.deepEqual((await http(widgetsPath, { status: 200 })).body, widget)
  await put('system/modules/example', { enabled: true })
  assert.equal((await http(`${api}/${note.id}`, { status: 200 })).body.body, 'Data')
  assert.equal((await http(`${api}/preferences`, { status: 200 })).body.recentLimit, 2)
  await http(`${api}/${note.id}`, { method: 'DELETE', status: 204 })
  await http(`${api}/${note.id}`, { status: 404 })
  assert.ok((await http('system/journal', { status: 200 })).body.some(entry => entry.action === 'module.disabled'))
  const started = Date.now()
  while ((await http('system/diagnostics', { status: 200 })).body.pending > 0) {
    assert.ok(Date.now() - started < 10000, 'outbox drained')
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  await put(menuPath, { revision: saved.revision, value: null })
  await put(widgetsPath, { revision: widget.revision, value: widgets.value })
  await put(`${api}/preferences`, { recentLimit: 3 })
  await http('auth/logout', { method: 'POST', status: 204 })
  await http('auth/session', { status: 401 })
})
