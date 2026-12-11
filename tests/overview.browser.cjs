const assert = require('node:assert/strict')
const { test } = require('node:test')
const { join } = require('node:path')
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright-core')

test('overview on desktop and mobile with live module data', { timeout: 150_000 }, async () => {
  const base = process.env.TEST_BASE_URL
  assert.ok(base && process.env.TEST_PASSWORD, 'Use an isolated instance with TEST_BASE_URL and TEST_PASSWORD')
  const browser = await chromium.launch({ executablePath: process.env.TEST_CHROME, args: ['--no-sandbox'] })
  const mobile = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, timezoneId: 'Asia/Yerevan' })
  const errors = []
  const stamp = Date.now().toString().slice(-7)
  const taskName = 'Задача ' + stamp
  const deckName = 'Набор ' + stamp
  const workoutName = 'Тренировка ' + stamp
  const noteName = 'Заметка ' + stamp
  let page = await mobile.newPage()
  const observe = current => {
    current.setDefaultTimeout(12_000)
    current.on('pageerror', error => errors.push(error.message))
    current.on('response', response => {
      if (response.status() >= 500) errors.push(response.status() + ' ' + response.request().method() + ' ' + new URL(response.url()).pathname)
    })
  }
  observe(page)
  const button = name => page.getByRole('button', { name, exact: true })
  const mode = name => page.locator('.overview-modes').getByText(name, { exact: true }).click()
  const showEvent = name => page.locator('.overview-slot-events, .overview-day-desktop').getByRole('button', { name: new RegExp(name) }).first().waitFor()
  const pressToday = () => button('Сегодня').click()
  const screenshots = process.env.TEST_SHOTS
  let headers
  let previousCatalog
  const previous = new Map()
  const cleanup = []
  async function api(path, method = 'GET', data) {
    const response = await mobile.request.fetch(base + '/api/' + path, { method, data, headers })
    assert.ok(response.ok(), method + ' ' + path + ' → ' + response.status() + ' ' + await response.text())
    return response.status() === 204 ? undefined : response.json()
  }
  async function setPreference(key, value) {
    const current = await api('system/preferences/' + key)
    await api('system/preferences/' + key, 'PUT', { revision: current.revision, value })
  }
  async function checkOverflow() {
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true)
  }
  async function swipe() {
    const strip = page.locator('.overview-swipe')
    await strip.scrollIntoViewIfNeeded()
    const area = await strip.boundingBox()
    const y = Math.round(area.y + area.height / 2)
    const cdp = await mobile.newCDPSession(page)
    for (const [type, offset] of [['touchStart', .85], ['touchMove', .65], ['touchMove', .45], ['touchMove', .2], ['touchEnd', 0]]) {
      await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: offset ? [{ x: Math.round(area.x + area.width * offset), y }] : [] })
    }
    await cdp.detach()
  }
  try {
    await page.goto(base)
    await page.getByLabel('Пароль', { exact: true }).fill(process.env.TEST_PASSWORD)
    await page.locator('button.login-submit').click()
    await page.getByRole('heading', { name: 'Мой день' }).waitFor()
    headers = { Origin: base, 'X-CSRF-Token': (await api('auth/session')).csrf }
    previousCatalog = await api('system/catalog')
    for (const id of ['tasks', 'traning', 'learning', 'example']) await api('system/modules/' + id, 'PUT', { enabled: true })
    for (const key of ['appearance', 'dashboard']) previous.set(key, (await api('system/preferences/' + key)).value)
    await setPreference('appearance', { theme: 'light' })
    await setPreference('dashboard', { ...previous.get('dashboard'), sources: {}, lastMode: 'week', showCompleted: true,
      blocks: previous.get('dashboard').blocks.map(block => ({ ...block, visible: block.id !== 'widgets' })) })
    const deck = await api('modules/learning/decks', 'POST', { title: deckName })
    cleanup.push('modules/learning/decks/' + deck.id)
    await api('modules/learning/decks/' + deck.id + '/cards', 'POST', { term: 'Apple', definition: 'Fruit' })
    await page.reload()
    await page.locator('.overview-week-days button').last().waitFor()
    await checkOverflow()
    const week = await page.locator('.overview-period strong').innerText()
    await swipe()
    await page.waitForFunction(title => document.querySelector('.overview-period strong')?.textContent !== title, week)
    assert.notEqual(await page.locator('.overview-period strong').innerText(), week)
    await mode('Месяц')
    const month = await page.locator('.overview-period strong').innerText()
    await swipe()
    await page.waitForFunction(title => document.querySelector('.overview-period strong')?.textContent !== title, month)
    assert.notEqual(await page.locator('.overview-period strong').innerText(), month)
    await pressToday()
    await mode('День')
    await page.locator('.overview-now').waitFor()

    await page.getByRole('navigation', { name: 'Быстрая навигация' }).getByRole('button', { name: 'Быстрые действия' }).click()
    const drawer = page.getByRole('dialog')
    await drawer.getByRole('button', { name: 'Новая задача' }).click()
    await drawer.getByLabel('Название').fill(taskName)
    await drawer.getByRole('button', { name: 'Создать задачу' }).click()
    await showEvent(taskName)
    const matches = await api('modules/tasks?q=' + encodeURIComponent(taskName))
    const task = matches.tasks.find(item => item.title === taskName)
    cleanup.push('modules/tasks/' + task.id)
    assert.equal(task.allDay, true)
    const date = await page.locator('.overview-date[aria-current=date]').getAttribute('aria-label')
    await page.locator('.overview-slot-events').getByRole('button', { name: 'Перенести задачу: ' + taskName, exact: true }).click()
    const field = drawer.getByLabel('Новая дата')
    const original = await field.inputValue()
    const next = new Date(Date.parse(original) + 86_400_000).toISOString().slice(0, 10)
    await field.fill(next)
    await drawer.getByRole('button', { name: 'Перенести' }).click()
    await page.locator('.overview-slot-events').getByText(taskName, { exact: true }).waitFor({ state: 'hidden' })
    await button('Следующий период').click()
    await showEvent(taskName)
    await page.locator('.overview-slot-events').getByRole('button', { name: 'Завершить задачу: ' + taskName, exact: true }).click()
    await page.locator('.overview-slot-events').getByRole('button', { name: 'Завершить задачу: ' + taskName, exact: true }).waitFor({ state: 'hidden' })
    assert.equal(new URL(page.url()).pathname, '/')
    assert.ok((await api('modules/tasks/' + task.id)).completedAt)
    await pressToday()
    assert.match(await page.locator('.overview-date[aria-pressed=true]').getAttribute('aria-label'), new RegExp(date.split(',')[0]))

    await page.locator('.overview-slot-quick').getByRole('button', { name: 'Новая заметка', exact: true }).click()
    await drawer.getByLabel('Название').fill(noteName)
    await drawer.getByLabel('Текст').fill('Текст для проверки даты')
    await drawer.getByRole('button', { name: 'Сохранить' }).click()
    await showEvent(noteName)
    const [note] = await api('modules/example/notes?q=' + encodeURIComponent(noteName))
    cleanup.push('modules/example/notes/' + note.id)
    assert.equal(note.calendarDay, original)

    await page.locator('.overview-slot-quick').getByRole('button', { name: 'Обучение', exact: true }).click()
    await drawer.getByText('Запланировать', { exact: true }).first().click()
    await drawer.getByRole('combobox').click()
    await page.locator('.ant-select-item-option-content').getByText(deckName, { exact: true }).click()
    await drawer.getByRole('button', { name: 'Запланировать', exact: true }).click()
    await showEvent(deckName)
    await page.locator('.overview-slot-events').getByRole('button', { name: 'Начать занятие: ' + deckName }).click()
    await page.waitForURL(/\/modules\/learning\/study\?deck=.*&session=/)
    const sessionId = new URL(page.url()).searchParams.get('session')
    const sessionPath = 'modules/learning/decks/' + deck.id + '/sessions/' + sessionId
    for (const answer of ['Fruit', 'Apple']) {
      await page.locator('.learning-choice').filter({ hasText: answer }).click()
      await button('Далее').click()
    }
    const term = page.getByRole('textbox', { name: 'Введите термин' })
    await term.fill('Apple')
    await term.press('Enter')
    await button('К результатам').click()
    assert.ok((await api(sessionPath)).result)
    await page.getByRole('navigation', { name: 'Быстрая навигация' }).getByRole('link', { name: 'Обзор' }).click()
    await showEvent(deckName)
    await page.locator('.overview-slot-progress').getByText('Повторено карточек').waitFor()
    const calendar = await api('modules/learning/calendar?from=' + original + '&to=' + next + '&zone=Asia%2FYerevan')
    assert.equal(calendar.plans.find(item => item.deckId === deck.id).sessionId, sessionId)
    assert.equal(calendar.repeats.find(item => item.deckId === deck.id).count, 1)
    await button('Следующий период').click()
    await page.locator('.overview-slot-events').getByRole('button', { name: 'Повторить карточки: ' + deckName }).click()
    await page.waitForURL(/\/modules\/learning\/study\?deck=.*&session=/)
    const review = await api('modules/learning/decks/' + deck.id + '/sessions/' + new URL(page.url()).searchParams.get('session'))
    assert.deepEqual(review.target, { kind: 'date', day: next })
    await page.goto(base)

    await page.locator('.overview-slot-quick').getByRole('button', { name: 'Тренировка', exact: true }).click()
    await drawer.getByText('Запланировать', { exact: true }).click()
    await drawer.getByText('Новая тренировка', { exact: true }).click()
    await drawer.getByLabel('Название тренировки').fill(workoutName)
    await drawer.getByRole('button', { name: 'Запланировать занятие' }).click()
    await showEvent(workoutName)
    await page.locator('.overview-slot-events').getByRole('button', { name: 'Начать тренировку: ' + workoutName }).click()
    await page.waitForURL(/\/modules\/traning\/calendar\?workout=/)
    const workoutId = new URL(page.url()).searchParams.get('workout')
    cleanup.push('modules/traning/workouts/' + workoutId)
    assert.equal((await api('modules/traning/workouts/' + workoutId)).status, 'active')
    await page.goto(base)
    await button('Настройки обзора').click()
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/system/preferences/dashboard') && response.request().method() === 'PUT' && response.ok()),
      drawer.getByRole('switch', { name: 'Показывать завершённые события' }).click(),
    ])
    assert.equal((await api('system/preferences/dashboard')).value.showCompleted, false)
    await drawer.locator('.ant-drawer-close').click()
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/system/preferences/dashboard') && response.request().method() === 'PUT' && response.ok()),
      mode('Неделя'),
    ])
    await page.reload()
    await page.locator('.overview-week-days').waitFor()
    await showEvent(noteName)
    await checkOverflow()
    if (screenshots) await page.screenshot({ path: join(screenshots, 'overview-mobile-light.png'), animations: 'disabled' })

    await setPreference('appearance', { theme: 'dark' })
    const desktop = await browser.newContext({ viewport: { width: 1440, height: 940 }, storageState: await mobile.storageState(), timezoneId: 'Asia/Yerevan' })
    page = await desktop.newPage()
    observe(page)
    await page.goto(base)
    await page.locator('.overview-week-grid').waitFor()
    assert.equal(await page.locator('.overview-week-head button').count(), 7)
    await showEvent(noteName)
    await page.waitForFunction(() => document.querySelector('.overview-plan [role=progressbar]')?.getAttribute('aria-valuenow') === '50')
    await checkOverflow()
    if (screenshots) await page.screenshot({ path: join(screenshots, 'overview-desktop-dark.png'), fullPage: true, animations: 'disabled' })
    await page.getByRole('link', { name: 'Настройки', exact: true }).click()
    await page.getByRole('heading', { name: 'Настройки', exact: true }).waitFor()
    await api('system/modules/example', 'PUT', { enabled: false })
    await page.goto(base)
    await page.locator('.overview-week-grid').waitFor()
    assert.equal(await page.getByRole('button', { name: 'Новая заметка' }).count(), 0)
    assert.equal(await page.getByText(noteName, { exact: true }).count(), 0)
    await api('system/modules/example', 'PUT', { enabled: true })
    assert.equal((await api('modules/example/notes/' + note.id)).id, note.id)
    assert.deepEqual(errors, [])
  } catch (error) {
    if (screenshots) await page.screenshot({ path: join(screenshots, 'overview-check-failure.png'), fullPage: true }).catch(() => undefined)
    if (errors.length) console.error(errors)
    throw error
  } finally {
    try {
      if (headers) {
        for (const path of cleanup.reverse()) await api(path, 'DELETE').catch(() => undefined)
        for (const [key, value] of previous) await setPreference(key, value)
        for (const item of previousCatalog?.modules ?? []) await api('system/modules/' + item.id, 'PUT', { enabled: item.enabled })
      }
    } finally {
      await browser.close()
    }
  }
})
