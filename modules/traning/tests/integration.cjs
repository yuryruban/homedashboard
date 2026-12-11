const assert = require('node:assert/strict')
const test = require('node:test')
const { randomUUID } = require('node:crypto')

const base = process.env.TEST_BASE_URL
const origin = process.env.TEST_ORIGIN ?? base
const password = process.env.TEST_PASSWORD

test('Training HTTP diary, outbox, import validation, revisions and module lifecycle', async () => {
  assert.ok(base && password, 'Run against an isolated app with TEST_BASE_URL and TEST_PASSWORD')
  let cookie, csrf
  async function http(path, status = 200, method = 'GET', data, extra = {}) {
    const response = await fetch(base + '/api/' + path, {
      method, headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(method === 'GET' ? {} : { Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf ?? '' }),
        ...extra,
      }, body: method === 'GET' ? undefined : JSON.stringify(data ?? {}),
    })
    const value = response.status === 204 ? null : await response.json()
    assert.equal(response.status, status, method + ' ' + path + ' · ' + JSON.stringify(value).slice(0, 500))
    return { response, value }
  }
  const api = 'modules/traning/'
  const get = async path => (await http(api + path)).value
  const write = async (path, data, status = 200, method = 'PUT') => (await http(api + path, status, method, data)).value
  await http(api + 'workouts', 401)
  const login = await http('auth/login', 200, 'POST', { password })
  cookie = login.response.headers.get('set-cookie').split(';')[0]
  csrf = login.value.csrf
  await http('system/modules/traning', 200, 'PUT', { enabled: true })
  const initial = await get('preferences')
  const prefs = { ...initial, weeklyGoal: 5 }
  await http(api + 'preferences', 403, 'PUT', prefs, { 'X-CSRF-Token': 'invalid' })
  await write('preferences', prefs)
  const catalog = await get('exercises')
  assert.ok(catalog.length >= 60)
  const original = catalog.find(value => value.sport === 'strength')
  const exercise = { ...original, id: randomUUID(), name: 'Проверка ' + randomUUID() }
  const legacyExercise = { ...exercise, id: randomUUID(), name: 'С собственным весом ' + randomUUID(), sport: 'bodyweight', video: '' }
  const legacyFile = { version: 1, exercises: [legacyExercise] }
  assert.equal((await write('catalog-preview', legacyFile, 201, 'POST')).count, 1)
  assert.equal((await write('catalog-import', legacyFile, 201, 'POST')).count, 1)
  assert.equal((await get('exercises')).find(row => row.id === legacyExercise.id).sport, 'functional')
  const alternate = { ...exercise, id: randomUUID(), name: 'Растяжка ' + randomUUID(), sport: 'stretching', kind: 'mobility', growth: 0, metrics: ['durationSeconds'], image: '', imageSource: '', video: '' }
  assert.equal((await write('catalog-import', { version: 1, exercises: [alternate] }, 201, 'POST')).count, 1)
  const normalized = (await get('exercises')).find(row => row.id === alternate.id)
  assert.equal(normalized.sport, 'mobility')
  assert.equal(normalized.kind, 'stretch')
  assert.deepEqual(normalized.metrics, ['seconds'])
  const file = { version: 1, exercises: [exercise, exercise, original] }
  assert.equal((await write('catalog-preview', file, 201, 'POST')).count, 1)
  assert.equal((await write('catalog-import', file, 201, 'POST')).count, 1)
  assert.equal((await write('catalog-import', file, 201, 'POST')).count, 0)
  const changedExercise = { ...exercise, description: 'Обновлено тестовым импортом' }
  const anotherExercise = { ...exercise, id: randomUUID(), name: 'Импорт ' + randomUUID() }
  const mixed = { version: 1, exercises: [changedExercise, anotherExercise] }
  const review = await write('catalog-preview', mixed, 201, 'POST')
  assert.equal(review.count, 1)
  assert.deepEqual(review.updates, [exercise.name])
  assert.equal((await write('catalog-import', mixed, 201, 'POST')).count, 1)
  assert.equal((await get('exercises')).find(row => row.id === exercise.id).description, exercise.description)
  const updated = await write('catalog-import', { ...mixed, updateExisting: true }, 201, 'POST')
  assert.deepEqual(updated.updates, [exercise.name])
  const afterImport = await get('exercises')
  assert.equal(afterImport.find(row => row.id === exercise.id).description, changedExercise.description)
  assert.equal(afterImport.filter(row => row.id === anotherExercise.id).length, 1)
  await write('catalog-import', { version: 1, exercises: [{ id: randomUUID() }] }, 400, 'POST')
  const entry = { id: randomUUID(), exercise, plan: { sets: 3, reps: 8, weight: 50 }, note: '' }
  const routine = { id: randomUUID(), name: 'Тест тренировки', description: '', note: '', minutes: 45,
    sport: 'strength', items: [entry] }
  await write('templates', { ...routine, archived: false })
  const startsAt = new Date(Date.now() + 36e5).toISOString()
  const endsAt = new Date(Date.now() + 72e5).toISOString()
  const planned = { ...routine, id: randomUUID(), startsAt, endsAt, status: 'planned', revision: 0,
    results: [], elapsed: 0, feeling: '' }
  const scheduled = (await write('workouts', planned)).workout
  assert.equal(scheduled.revision, 1)
  const weeklyBase = { ...planned, id: randomUUID(), name: 'Недельная серия' }
  const seriesId = randomUUID()
  assert.equal((await write('series/weekly', { base: weeklyBase, seriesId, days: ['2027-03-22', '2027-03-29'],
    time: '18:30', timeZone: 'Europe/Berlin', createTemplate: false }, 201, 'POST')).count, 2)
  const weeklyRows = (await get('workouts')).filter(row => row.seriesId === seriesId).sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  assert.equal(Date.parse(weeklyRows[1].startsAt) - Date.parse(weeklyRows[0].startsAt), 167 * 3600000)
  const completedWeekly = await write('workouts', { ...weeklyRows[0], status: 'completed', finishedAt: weeklyRows[0].endsAt })
  await write('series/change', { anchor: weeklyRows[1].id, scope: 'all', action: 'edit', name: 'Обновлённая серия' }, 201, 'POST')
  assert.equal((await get('workouts/' + weeklyRows[0].id)).name, completedWeekly.workout.name)
  assert.equal((await get('workouts/' + weeklyRows[1].id)).name, 'Обновлённая серия')
  const quickId = randomUUID()
  const quick = { ...planned, id: quickId, templateId: quickId, quickStart: 'new', status: 'active', name: 'Быстрый старт', items: [] }
  const started = (await write('workouts', quick)).workout
  assert.equal((await write('workouts', quick)).workout.revision, started.revision)
  await write('workouts', { ...started, items: [entry], results: [{ itemId: entry.id, state: 'pending',
    workingWeight: 65, plannedSets: 4, plannedReps: 10, note: 'Фактический комментарий',
    metrics: {}, sets: [{ reps: 6, weight: 80, state: 'done' }] }] })
  const quickTemplate = (await get('templates')).find(row => row.id === quickId)
  assert.deepEqual(quickTemplate.items[0].plan, { sets: 4, reps: 10, weight: 65 })
  assert.equal(quickTemplate.items[0].note, '')
  const repeating = [randomUUID(), randomUUID()]
  const repeatBase = { ...planned, id: randomUUID(), name: 'Серия' }
  assert.deepEqual(await write('series', { base: repeatBase, ids: repeating, everyDays: 7 }, 201, 'POST'), { count: 3 })
  const lastRepeat = await get('workouts/' + repeating[1])
  assert.equal(Date.parse(lastRepeat.startsAt) - Date.parse(repeatBase.startsAt), 14 * 86_400_000)
  const active = (await write('workouts', { ...scheduled, status: 'active', runningSince: new Date().toISOString() })).workout
  await write('workouts', { ...scheduled, name: 'Старая версия' }, 409)
  await write('exercises', { ...exercise, name: 'Архив ' + exercise.id, archived: true })
  await write('templates', { ...routine, name: 'Изменённый шаблон', archived: false, items: [] })
  const before = await get('workouts/' + planned.id)
  assert.equal(before.items[0].exercise.name, exercise.name)
  assert.equal(before.items[0].plan.weight, 50)
  const other = { ...entry, id: randomUUID(), exercise: original }
  const done = { ...active, status: 'completed', runningSince: undefined, finishedAt: endsAt, elapsed: 1300,
    items: [other, entry], results: [{ itemId: entry.id, state: 'done', note: 'Хорошо',
      workingWeight: 70, metrics: { weight: 55, restSeconds: 90 },
      sets: [{ reps: 8 }, { id: randomUUID(), state: 'done', reps: 5, weight: 60, restSeconds: 132 },
        { id: randomUUID(), state: 'skipped', reps: 12, weight: 80 }] }] }
  const saved = await write('workouts', done)
  assert.ok(saved.records.some(value => value.includes('60 кг')))
  assert.equal((await write('workouts', done)).workout.revision, saved.workout.revision)
  assert.deepEqual((await get('workouts/' + planned.id)).results.map(row => JSON.parse(JSON.stringify(row))), done.results)
  const payload = JSON.stringify({ ...routine, id: randomUUID(), archived: false,
    items: Array.from({ length: 110 }, () => ({ ...entry, id: randomUUID() })) })
  const upload = randomUUID()
  const parts = Math.ceil(payload.length / 3500)
  for (let position = 0; position < parts; position++)
    await write('uploads/' + upload, { position, content: payload.slice(position * 3500, (position + 1) * 3500) })
  assert.equal((await write('templates', { upload, parts })).items.length, 110)
  const occupied = new Set((await get('measurements')).map(row => row.day))
  const dayAt = index => new Date(Date.UTC(2020, 0, index)).toISOString().slice(0, 10)
  let dayIndex = 1
  while (occupied.has(dayAt(dayIndex)) || occupied.has(dayAt(dayIndex + 1))) dayIndex += 2
  const measurement = { id: randomUUID(), day: dayAt(dayIndex), weight: 80, height: 180 }
  const measured = await write('measurements', measurement)
  assert.equal(measured.calculated.bmi, 24.7)
  await write('measurements', { ...measurement, id: randomUUID(), day: dayAt(dayIndex + 1), weight: 81 })
  assert.equal((await get('measurements')).find(value => value.id === measurement.id).weight, 80)
  const snapshot = await get('backup')
  const smallCopy = { ...snapshot, exercises: [], templates: [], workouts: [saved.workout], measurements: [measurement] }
  assert.deepEqual(await write('restore', smallCopy, 201, 'POST'), { exercises: 0, templates: 0, workouts: 0, measurements: 0 })
  const alarmStarted = Date.now()
  while (!(await get('notices')).some(value => value.label.includes(exercise.name + ' · 60 кг'))) {
    assert.ok(Date.now() - alarmStarted < 10_000, 'completion notice delivered by outbox')
    await new Promise(resolve => setTimeout(resolve, 150))
  }
  await write('notices', {})
  assert.ok((await get('notices?all=true')).some(value => value.read))
  const disabled = (await http('system/modules/traning', 200, 'PUT', { enabled: false })).value
  assert.equal(disabled.extensions.some(value => value.module === 'traning'), false)
  await http(api + 'workouts', 404)
  await http(api + 'workouts', 404, 'PUT', planned)
  await http('system/modules/traning', 200, 'PUT', { enabled: true })
  assert.equal((await get('preferences')).weeklyGoal, 5)
  assert.equal((await get('workouts/' + planned.id)).status, 'completed')
  if (process.env.TEST_WAIT_REMINDERS === '1') {
    const label = 'Проверка напоминания ' + randomUUID()
    const now = Date.now()
    const upcoming = { ...planned, id: randomUUID(), name: label,
      startsAt: new Date(now + 5 * 60_000).toISOString(), endsAt: new Date(now + 50 * 60_000).toISOString() }
    const missed = { ...planned, id: randomUUID(), name: label,
      startsAt: new Date(now - 50 * 60_000).toISOString(), endsAt: new Date(now - 5 * 60_000).toISOString() }
    await write('workouts', upcoming)
    await write('workouts', missed)
    const until = now + 70_000
    let messages = []
    do {
      await new Promise(resolve => setTimeout(resolve, 500))
      messages = (await get('notices')).filter(value => value.label.includes(label))
    } while (messages.length < 2 && Date.now() < until)
    assert.ok(messages.some(value => value.label.startsWith('Скоро тренировка')))
    assert.ok(messages.some(value => value.label.startsWith('Пропущена тренировка')))
    assert.equal((await get('workouts/' + missed.id)).status, 'missed')
  }
  await write('preferences', initial)
  const beforeClear = await get('exercises')
  const cleared = await write('catalog-clear', {}, 201, 'POST')
  assert.equal(cleared.count, beforeClear.length)
  assert.deepEqual(await get('exercises'), [])
  assert.equal((await get('workouts/' + planned.id)).status, 'completed')
  assert.equal((await write('catalog-clear', {}, 201, 'POST')).count, 0)
})
