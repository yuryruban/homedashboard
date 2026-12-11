const assert = require('node:assert/strict')
const fs = require('node:fs/promises')
const { test } = require('node:test')
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright-core')

test('exercise library on desktop and mobile preserves workouts and portable images', async () => {
  const base = process.env.TEST_BASE_URL
  assert.ok(base && process.env.TEST_PASSWORD)
  const browser = await chromium.launch({ executablePath: process.env.TEST_CHROME, headless: true, args: ['--no-sandbox'] })
  const context = await browser.newContext({ viewport: { width: 1360, height: 940 }, timezoneId: 'Asia/Yerevan' })
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  const failures = []
  page.on('pageerror', error => failures.push(error.message))
  const route = base + '/modules/traning/'
  const api = base + '/api/modules/traning/'
  const stamp = crypto.randomUUID().slice(0, 6)
  const name = 'Жим для каталога ' + stamp
  const second = name + ' импорт'
  const click = (name, owner = page) => owner.getByRole('button', { name, exact: true }).first().click()
  const card = name => page.locator('.exercise-card').filter({
    has: page.getByRole('button', { name: 'Открыть: ' + name, exact: true }),
  })
  const count = () => page.locator('.exercise-card').count()
  const menu = async (trigger, label, owner = page) => {
    await click(trigger, owner)
    await page.getByRole('menu').getByText(label, { exact: true }).click()
  }
  const query = value => page.getByLabel('Поиск упражнений', { exact: true }).fill(value)
  const fit = async () => {
    const width = await page.evaluate(() => document.documentElement.scrollWidth)
    assert.ok(width <= page.viewportSize().width + 1, 'horizontal overflow: ' + width)
  }
  const image = 'modules/traning/frontend/media/wger-73.webp'
  const replacementImage = 'modules/traning/frontend/media/wger-537.webp'
  try {
    await page.goto(base)
    await page.getByLabel('Пароль', { exact: true }).fill(process.env.TEST_PASSWORD)
    await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/system/catalog') && response.ok()),
      page.locator('button.login-submit').click()])
    const session = await (await context.request.get(base + '/api/auth/session')).json()
    const headers = { Origin: base, 'X-CSRF-Token': session.csrf }
    assert.ok((await context.request.put(base + '/api/system/modules/traning', { headers, data: { enabled: true } })).ok())
    const appearance = await (await context.request.get(base + '/api/system/preferences/appearance')).json()
    assert.ok((await context.request.put(base + '/api/system/preferences/appearance', { headers,
      data: { revision: appearance.revision, value: { theme: 'light' } } })).ok())
    await page.goto(route + 'exercises')
    await page.locator('.exercise-card').first().waitFor()
    assert.ok(await count() > 5)
    await query('barbell bench press')
    await card('Жим штанги лёжа').waitFor()
    await query('')
    await page.getByRole('button', { name: /^Фильтры/ }).click()
    const filters = page.getByRole('dialog')
    await click('Грудь · спереди', filters)
    assert.equal(await filters.getByRole('button', { name: 'Грудь · спереди', exact: true }).getAttribute('aria-pressed'), 'true')
    const equipment = filters.getByRole('combobox', { name: 'Оборудование в фильтрах', exact: true })
    await equipment.click()
    await equipment.fill('Штанга')
    await page.locator('.ant-select-dropdown:visible .ant-select-item-option-content').getByText('Штанга', { exact: true }).click()
    await filters.getByRole('button', { name: /^Показать / }).click()
    await filters.waitFor({ state: 'hidden' })
    await card('Жим штанги лёжа').waitFor()
    assert.equal(await card('Бег на дорожке').count(), 0)
    await click('Сбросить')
    await fit()
    if (process.env.TEST_SHOTS) await page.screenshot({ path: process.env.TEST_SHOTS + '/exercise-catalog-desktop.png' })
    await click('Добавить упражнение')
    const startedAt = Date.now()
    await page.getByLabel('Название упражнения', { exact: true }).fill(name)
    await page.locator('.exercise-muscle-choices').getByRole('button', { name: 'Грудь', exact: true }).click()
    await click('Сохранить упражнение')
    await page.getByRole('heading', { name, exact: true }).waitFor()
    console.log('Quick exercise creation:', ((Date.now() - startedAt) / 1000).toFixed(1), 's')
    let item = (await (await context.request.get(api + 'exercises')).json()).find(item => item.name === name)
    assert.ok(item)
    await page.goto(route + 'exercise-editor?exercise=' + item.id)
    await page.getByLabel('Файл изображения', { exact: true }).setInputFiles(replacementImage)
    await click('Удалить фото')
    await page.getByLabel('Файл изображения', { exact: true }).setInputFiles(image)
    await page.locator('.exercise-file-drop img').waitFor()
    await click('Сохранить упражнение')
    await page.getByRole('heading', { name, exact: true }).waitFor()
    item = (await (await context.request.get(api + 'exercises')).json()).find(value => value.id === item.id)
    assert.match(item.image, /^data:image\/webp/)
    await click('В избранное')
    await page.getByRole('button', { name: 'Убрать из избранного', exact: true }).waitFor()
    await page.goto(route + 'exercises')
    await query(name)
    const created = card(name)
    await menu('Действия: ' + name, 'Закрепить', created)
    await created.locator('.traning-handle').waitFor()
    await menu('Действия каталога', 'Выбрать упражнения')
    await created.getByRole('checkbox', { name: 'Выбрать ' + name, exact: true }).check()
    await click('В избранное', page.locator('.exercise-bulk'))
    const capture = page.waitForEvent('download')
    await click('Экспорт', page.locator('.exercise-bulk'))
    const downloaded = JSON.parse(await fs.readFile(await (await capture).path(), 'utf8'))
    assert.match(downloaded.exercises[0].image, /^data:image\/webp/)
    downloaded.exercises[0].id = crypto.randomUUID()
    downloaded.exercises[0].name = second
    downloaded.exercises[0].pinRank = null
    await click('Готово')
    await menu('Действия каталога', 'Импорт JSON')
    const dialog = page.getByRole('dialog')
    await dialog.locator('input[type=file]').setInputFiles({ name: 'portable.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(downloaded.exercises)) })
    await dialog.getByText('Новых 1', { exact: false }).waitFor()
    await click('Импортировать', dialog)
    await dialog.waitFor({ state: 'hidden' })
    // Reimporting unchanged records must remain possible and must not create duplicates.
    await menu('Действия каталога', 'Импорт JSON')
    await dialog.locator('input[type=file]').setInputFiles({ name: 'same.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(downloaded)) })
    await dialog.getByText('Новых 0 · совпадений 1', { exact: false }).waitFor()
    await click('Импортировать', dialog)
    await dialog.waitFor({ state: 'hidden' })
    const changed = { ...downloaded.exercises[0], description: 'Изменено при тестовом импорте' }
    const fresh = { ...downloaded.exercises[0], id: crypto.randomUUID(), name: second + ' новый' }
    for (const updateExisting of [false, true]) {
      await menu('Действия каталога', 'Импорт JSON')
      await dialog.locator('input[type=file]').setInputFiles({ name: 'mixed.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify({ version: 1, exercises: [changed, fresh] })) })
      await dialog.getByText('к обновлению 1', { exact: false }).waitFor()
      if (updateExisting) await dialog.getByRole('checkbox', { name: 'Обновить совпадающие записи' }).check()
      await click('Импортировать', dialog)
      await dialog.waitFor({ state: 'hidden' })
      const rows = await (await context.request.get(api + 'exercises')).json()
      assert.equal(rows.filter(row => row.id === fresh.id).length, 1)
      assert.equal(rows.find(row => row.id === changed.id).description, updateExisting ? changed.description : downloaded.exercises[0].description)
    }
    await menu('Действия: ' + second, 'Закрепить', card(second))
    await menu('Действия: ' + second, 'Поднять закреплённое', card(second))
    await page.waitForFunction(name => document.querySelector('.exercise-card .exercise-card-title')?.textContent.trim() === name, second)
    await menu('Действия каталога', 'Выбрать упражнения')
    await card(second).getByRole('checkbox', { name: 'Выбрать ' + second, exact: true }).check()
    await click('Архивировать', page.locator('.exercise-bulk'))
    await card(second).waitFor({ state: 'hidden' })
    await click('Готово')
    await page.getByRole('tab', { name: 'Архив', exact: true }).click()
    await menu('Действия: ' + second, 'Восстановить', card(second))
    await page.getByRole('tab', { name: 'Все упражнения', exact: true }).click()
    await page.goto(route + 'exercise-view?exercise=' + item.id)
    await page.getByRole('link', { name: /В тренировку/ }).click()
    await page.getByRole('dialog').getByRole('button', { name, exact: true }).waitFor()
    await page.keyboard.press('Escape')
    const itemId = crypto.randomUUID()
    const started = new Date(Date.now() - 3_600_000).toISOString()
    const ended = new Date(Date.now() - 2_400_000).toISOString()
    const finished = await context.request.put(api + 'workouts', { headers, data: {
      id: crypto.randomUUID(), name: 'История каталога ' + stamp, sport: 'strength', description: '', note: '', minutes: 20,
      items: [{ id: itemId, exercise: item, plan: { sets: 2, reps: 8 }, note: '' }], startsAt: started, endsAt: ended,
      status: 'completed', revision: 0, finishedAt: ended, elapsed: 600, feeling: '',
      results: [{ itemId, state: 'done', metrics: { weight: 55 }, sets: [{ reps: 8 }], note: '' }],
    } })
    assert.ok(finished.ok())
    await page.goto(route + 'exercises')
    await query(name)
    await menu('Действия: ' + name, 'Удалить', card(name))
    await click('Удалить', page.getByRole('dialog'))
    await card(name).waitFor({ state: 'hidden' })
    await page.goto(route + 'progress?exercise=' + item.id)
    await page.getByText('Силовые тренировки', { exact: true }).waitFor()
    assert.ok((await (await context.request.get(api + 'workouts')).json()).some(row =>
      row.items.some(entry => entry.exercise.id === item.id) && row.results[0]?.metrics.weight === 55))
    await page.setViewportSize({ width: 390, height: 844 })
    const currentAppearance = await (await context.request.get(base + '/api/system/preferences/appearance')).json()
    assert.ok((await context.request.put(base + '/api/system/preferences/appearance', { headers,
      data: { revision: currentAppearance.revision, value: { theme: 'dark' } } })).ok())
    await page.goto(route + 'exercises')
    await query('')
    await page.locator('.exercise-card').nth(9).waitFor()
    await fit()
    await page.waitForFunction(() => getComputedStyle(document.querySelector('.exercise-card')).backgroundColor === 'rgb(27, 34, 52)')
    if (process.env.TEST_SHOTS) await page.screenshot({ path: process.env.TEST_SHOTS + '/exercise-catalog-mobile.png' })
    await page.getByRole('button', { name: /^Фильтры/ }).click()
    await page.getByRole('dialog').getByRole('button', { name: 'Спина · сзади', exact: true }).waitFor()
    await fit()
    await page.goto(route + 'template-builder')
    await click('Добавить упражнения')
    const picker = page.getByRole('dialog')
    await click('Новое упражнение', picker)
    const inline = 'Упражнение из конструктора ' + stamp
    await picker.getByLabel('Название упражнения', { exact: true }).fill(inline)
    await picker.locator('.exercise-muscle-choices').getByRole('button', { name: 'Грудь', exact: true }).click()
    await click('Сохранить упражнение', picker)
    if (await picker.isVisible()) await page.keyboard.press('Escape')
    await page.locator('.traning-builder-row').getByText(inline, { exact: true }).waitFor()
    await fit()
    assert.deepEqual(failures, [])
  } catch (error) {
    if (process.env.TEST_SHOTS) await page.screenshot({ path: process.env.TEST_SHOTS + '/exercise-catalog-failure.png', fullPage: true }).catch(() => {})
    throw error
  } finally { await browser.close() }
})
