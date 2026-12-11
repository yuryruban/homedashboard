const assert = require('node:assert/strict')
const { randomUUID } = require('node:crypto')
const test = require('node:test')

const base = process.env.TEST_BASE_URL
const origin = process.env.TEST_ORIGIN ?? base
const password = process.env.TEST_PASSWORD

test('Learning HTTP lifecycle, card operations, resumable exercises and exactly-once reviews', async () => {
  assert.ok(base && password, 'Use an isolated instance with TEST_BASE_URL and TEST_PASSWORD')
  let cookie, csrf
  const decks = []
  const root = 'modules/learning'
  const api = root + '/decks'
  const zone = 'Asia/Yerevan'
  async function http(path, status = 200, method = 'GET', data, headers = {}) {
    const response = await fetch(base + '/api/' + path, {
      method, headers: {
        ...(cookie ? { Cookie: cookie } : {}),
        ...(method === 'GET' ? {} : { Origin: origin, 'Content-Type': 'application/json', 'X-CSRF-Token': csrf ?? '' }),
        ...headers,
      }, body: method === 'GET' ? undefined : JSON.stringify(data ?? {}),
    })
    assert.equal(response.headers.get('cache-control'), 'no-store')
    const value = response.status === 204 ? null : await response.json()
    assert.equal(response.status, status, method + ' ' + path + ' ' + JSON.stringify(value))
    if (path === 'auth/login') {
      cookie = response.headers.get('set-cookie').split(';')[0]
      csrf = value.csrf
    }
    return value
  }
  const enabled = value => http('system/modules/learning', 200, 'PUT', { enabled: value })
  const setSettings = (path, keyboard) => http(path + '/settings', 204, 'PUT', {
    keyboard, shuffle: false, flashLimit: 2, memoryLimit: null,
  })
  const newDeck = async title => {
    const { id } = await http(api, 201, 'POST', { title })
    decks.push(id)
    return api + '/' + id
  }
  const newCard = (deck, term, definition) => http(deck + '/cards', 201, 'POST', { term, definition })
  const deckView = path => http(path + '?zone=' + encodeURIComponent(zone))
  const start = (deck, mode, target = { kind: 'list', list: 'all' }) => http(deck + '/study', 201, 'POST', { mode, target, zone })
  const attempt = (path, question, answer) => http(path + '/answers', 201, 'POST', { sequence: question.sequence, answer })

  await http(api, 401)
  await http('auth/login', 200, 'POST', { password })
  const current = (await http('system/catalog')).modules.find(module => module.id === 'learning')
  const previousPrefs = current.enabled ? await http(root + '/preferences') : null
  await enabled(true)
  try {
    await http(api, 403, 'POST', { title: 'CSRF' }, { 'X-CSRF-Token': 'invalid' })
    await http(api, 400, 'POST', { title: ' ' })
    await http(root + '/preferences', 200, 'PUT', { timeZone: zone })
    const cover = 'data:image/webp;base64,UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEAAUAmJaQAA3AA/vuUAAA='
    const deck = await newDeck('Learning HTTP test')
    await http(deck, 400, 'PUT', { title: 'Invalid image', image: 'data:image/svg+xml;base64,AAAA' })
    await http(deck, 200, 'PUT', { title: 'With cover', image: cover })
    const other = await newDeck('Other deck')
    await http(deck, 200, 'PUT', { title: 'Updated deck', description: 'Description' })
    for (const keyboard of ['ru', 'en', 'hy']) {
      await setSettings(deck, keyboard)
      assert.equal((await deckView(deck)).settings.keyboard, keyboard)
    }

    const apple = await newCard(deck, 'Apple', 'Fruit')
    const pear = await newCard(deck, 'Pear', 'Another fruit')
    let imported = [{ id: randomUUID(), term: 'tree', definition: 'plant' }, { id: randomUUID(), term: 'star', definition: 'sky' }]
    assert.equal((await http(deck + '/import', 201, 'POST', { cards: imported })).count, 2)
    assert.equal((await http(deck + '/import', 201, 'POST', { cards: imported })).count, 0)
    await http(deck + '/cards/' + pear.id, 204, 'PUT', { term: 'Pear', definition: 'Green fruit' })
    await http(deck + '/cards/' + pear.id + '/move', 204, 'PUT', { targetId: apple.id })
    await http(other + '/cards/' + apple.id, 404, 'PUT', { term: 'Other', definition: 'Other' })
    await http(deck + '/cards/' + imported[1].id, 204, 'DELETE')
    let detail = await deckView(deck)
    assert.deepEqual(detail.cards.map(card => card.term), ['Pear', 'Apple', 'tree'])
    assert.equal(detail.title, 'Updated deck')
    assert.equal(detail.image, cover)
    assert.equal((await http(api)).find(item => item.id === detail.id).image, cover)
    assert.equal(detail.cards[0].definition, 'Green fruit')

    const copy = await http(deck + '/duplicate', 201, 'POST')
    decks.push(copy.id)
    const copied = await deckView(api + '/' + copy.id)
    assert.deepEqual(copied.cards.map(card => card.term), ['Pear', 'Apple', 'tree'])
    assert.deepEqual(copied.settings, detail.settings)
    assert.equal(copied.image, cover)
    await http(api + '/' + copy.id, 200, 'PUT', { title: copied.title, image: null })
    assert.equal((await deckView(api + '/' + copy.id)).image, null)

    const flash = await start(deck, 'flash')
    assert.equal(flash.mode, 'flash')
    assert.deepEqual(flash.session.cards.map(card => card.term), ['Pear', 'Apple'])
    assert.deepEqual((await deckView(deck)).cards.map(card => card.stage), [1, 1, 1])

    const flashPath = deck + '/flash/' + flash.session.id
    assert.deepEqual(await http(flashPath), flash.session)
    await http(flashPath, 204, 'PUT')
    await http(flashPath, 204, 'PUT')
    assert.equal((await http(flashPath)).completed, true)
    assert.deepEqual((await deckView(deck)).cards.map(card => card.stage), [1, 1, 1])

    const target = { kind: 'selection', ids: [apple.id, pear.id] }
    await http(other + '/study', 400, 'POST', { mode: 'memory', target, zone })
    let session = (await start(deck, 'memory', target)).session
    assert.equal(session.keyboard, 'hy')
    assert.deepEqual(session.target, target)
    assert.equal(session.cardCount, 2)
    assert.equal(session.incorrect, 0)
    const saved = deck + '/sessions/' + session.id
    await http(other + '/sessions/' + session.id, 404)
    await http(deck + '/study', 409, 'POST', { mode: 'memory', target, zone })
    const wrong = ['Fruit', 'Green fruit'].find(answer => session.question.options.includes(answer) &&
      answer !== (session.question.prompt === 'Pear' ? 'Green fruit' : 'Fruit'))
    const missed = await attempt(saved, session.question, wrong)
    assert.equal(missed.feedback.correct, false)
    assert.equal(missed.session.incorrect, 1)
    assert.equal(missed.session.pendingRetries, 1)
    assert.equal(missed.feedback.correctAnswer, 'Green fruit')
    const replay = await attempt(saved, session.question, wrong)
    assert.deepEqual(replay, missed)
    session = missed.session
    const offline = await enabled(false)
    assert.ok(!offline.extensions.some(extension => extension.module === 'learning'))
    await http(api, 404)
    await http(saved, 404)
    const online = await enabled(true)
    assert.ok(online.extensions.some(extension => extension.module === 'learning' && extension.kind === 'menu'))
    assert.deepEqual(await http(saved), session)
    assert.equal((await http(root + '/preferences')).timeZone, zone)

    let retryTwice = true
    let final
    let steps = 0
    while (session.question) {
      assert.ok(++steps < 15)
      const question = session.question
      const answers = { Pear: 'Green fruit', Apple: 'Fruit', 'Green fruit': 'Pear', Fruit: 'Apple' }
      const correct = answers[question.prompt]
      const answer = question.exercise === 1 && question.retry && retryTwice ? 'Fruit'
        : question.exercise === 3 ? '   ' + correct.toUpperCase() + '  ' : correct
      if (question.retry) retryTwice = false
      final = { question, answer }
      session = (await attempt(saved, question, answer)).session
    }
    assert.equal(session.result.errorCards, 1)
    assert.equal(session.result.correct, 6)
    assert.equal(session.result.incorrect, 2)
    assert.equal(session.result.firstAccuracy, 83)
    const duplicateFinal = await Promise.all([attempt(saved, final.question, final.answer), attempt(saved, final.question, final.answer)])
    assert.deepEqual(duplicateFinal.map(response => response.session.result), [session.result, session.result])
    detail = await deckView(deck)
    assert.deepEqual(detail.cards.map(card => card.stage), [2, 2, 1])
    const { reviews } = await http(deck + '/cards/' + pear.id + '/history')
    assert.equal(reviews.length, 1)
    assert.equal(reviews[0].hadError, true)
    assert.deepEqual(reviews[0].attempts.map(answer => [answer.correct, answer.firstAttempt]),
      [[false, true], [false, false], [true, false], [true, true], [true, true]])
    const stats = await http(deck + '/statistics?zone=' + encodeURIComponent(zone))
    assert.deepEqual(detail.stageCounts, [1, 2, 0, 0, 0, 0, 0])
    assert.equal(detail.tomorrowCount, 2)
    assert.equal(detail.todayCount, 0)
    assert.equal(detail.overdueCount, 0)
    assert.equal(detail.firstAccuracy, 83)
    assert.equal(detail.cards.find(card => card.id === pear.id).errors, 2)
    const summary = (await http(api)).find(item => item.id === detail.id)
    assert.equal(summary.firstAccuracy, detail.firstAccuracy)
    assert.deepEqual(summary.stageCounts, detail.stageCounts)
    assert.equal(stats.completedSessions, 2)
    assert.equal(stats.incorrect, 2)
    assert.equal(stats.difficult[0].id, pear.id)
    assert.equal(stats.forecast[0].count, 2)
    const abandoned = await start(deck, 'memory', { kind: 'stage', stage: 2 })
    const originalPath = deck + '/sessions/' + abandoned.session.id
    const replacement = { mode: 'memory', target: { kind: 'list', list: 'new' }, zone, replaceActive: true }
    await http(deck + '/study', 400, 'POST', { ...replacement, target: { kind: 'list', list: 'learned' } })
    assert.equal((await deckView(deck)).activeSession, abandoned.session.id)
    const next = await http(deck + '/study', 201, 'POST', replacement)
    assert.notEqual(next.session.id, abandoned.session.id)
    assert.equal(next.session.question.prompt, 'tree')
    await http(originalPath, 404)
    assert.equal((await deckView(deck)).activeSession, next.session.id)
    assert.deepEqual((await deckView(deck)).cards.map(card => card.stage), [2, 2, 1])
    await http(deck + '/sessions/' + next.session.id, 204, 'DELETE')
    assert.equal((await deckView(deck)).activeSession, null)
    await http('auth/logout', 204, 'POST')
    await http(api, 401)
    await http('auth/login', 200, 'POST', { password })
    assert.equal((await deckView(deck)).cards.length, 3)
    const otherCard = await newCard(other, 'Keep', 'Untouched')
    const beforeClear = await deckView(deck)
    await http(deck + '/cards', 403, 'DELETE', {}, { 'X-CSRF-Token': 'invalid' })
    await http(deck + '/cards', 204, 'DELETE')
    const cleared = await deckView(deck)
    assert.equal(cleared.title, beforeClear.title)
    assert.deepEqual(cleared.settings, beforeClear.settings)
    assert.deepEqual(cleared.cards, [])
    assert.equal(cleared.activeSession, null)
    assert.equal((await http(deck + '/statistics?zone=' + encodeURIComponent(zone))).completedSessions, 0)
    await http(saved, 404)
    await http(deck + '/cards/' + pear.id + '/history', 404)
    assert.equal((await deckView(other)).cards[0].id, otherCard.id)
    await http(deck + '/cards', 204, 'DELETE')
    await http(api, 403, 'DELETE', {}, { 'X-CSRF-Token': 'invalid' })
    await http(api, 204, 'DELETE')
    assert.deepEqual(await http(api), [])
    await http(deck, 404)
    await http(saved, 404)
    assert.equal((await http(root + '/preferences')).timeZone, zone)
    decks.length = 0
  } finally {
    for (const id of decks) await http(api + '/' + id, 204, 'DELETE')
    await http(root + '/preferences', 200, 'PUT', previousPrefs ?? { timeZone: null })
    await enabled(current.enabled)
    await http('auth/logout', 204, 'POST')
  }
})
