const assert = require('node:assert/strict')
const { test } = require('node:test')
const { join } = require('node:path')
const { chromium } = require(process.env.PLAYWRIGHT_PATH ?? 'playwright-core')

test('shared training layout and responsive section navigation', async () => {
  const base = process.env.TEST_BASE_URL
  assert.ok(base && process.env.TEST_PASSWORD, 'Run against the isolated web app')
  const browser = await chromium.launch({ executablePath: process.env.TEST_CHROME, headless: true, args: ['--no-sandbox'] })
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, hasTouch: true })
  const page = await context.newPage()
  page.setDefaultTimeout(12_000)
  const failures = []
  page.on('pageerror', error => failures.push(error.message))
  const sections = [
    ['Календарь', 'Тренировки', 'calendar'],
    ['Упражнения', 'Каталог упражнений', 'exercises'],
    ['Шаблоны', 'Шаблоны', 'templates'],
    ['Измерения', 'Мои параметры', 'measurements'],
    ['Прогресс', 'Статистика', 'progress'],
    ['Настройки тренировок', 'Настройки', 'preferences'],
  ]
  const layout = page.locator('.training-layout')
  const navigation = layout.getByRole('navigation', { name: 'Разделы тренировок' })
  async function noOverflow() {
    const widths = await page.evaluate(() => [document.documentElement.scrollWidth, document.documentElement.clientWidth])
    assert.ok(widths[0] <= widths[1] + 1, page.url() + ' · ' + widths.join(' > '))
  }
  try {
    await page.goto(base)
    await page.getByLabel('Пароль', { exact: true }).fill(process.env.TEST_PASSWORD)
    await Promise.all([page.waitForResponse(response => response.url().endsWith('/api/system/catalog') && response.ok()),
      page.locator('button.login-submit').click()])
    const session = await (await context.request.get(base + '/api/auth/session')).json()
    assert.ok((await context.request.put(base + '/api/system/modules/traning', {
      headers: { Origin: base, 'X-CSRF-Token': session.csrf }, data: { enabled: true },
    })).ok())
    await page.goto(base + '/modules/traning/calendar')
    let surface
    for (const width of [1280, 390, 320]) {
      await page.setViewportSize({ width, height: width === 1280 ? 900 : 844 })
      for (const [tab, heading, route] of sections) {
        const link = (route === 'preferences' ? layout : navigation).getByRole('link', { name: tab, exact: true })
        await link.click()
        await layout.getByRole('heading', { level: 1, name: heading, exact: true }).waitFor()
        await layout.locator('.loading').first().waitFor({ state: 'hidden' })
        assert.equal(await link.getAttribute('aria-current'), 'page')
        assert.equal(await navigation.getByRole('link').count(), 5)
        const background = await layout.evaluate(element => getComputedStyle(element).backgroundImage)
        surface ??= background
        assert.equal(background, surface)
        await noOverflow()
        if (process.env.TEST_SHOTS && width !== 320) {
          await page.evaluate(() => window.scrollTo(0, 0))
          await page.screenshot({ path: join(process.env.TEST_SHOTS, 'training-' + route + '-' + width + '.png') })
        }
      }
    }
    const goal = layout.getByLabel(/Цель тренировок за неделю/)
    const newGoal = (await goal.inputValue()) === '4' ? 5 : 4
    await goal.fill(String(newGoal))
    await Promise.all([
      page.waitForResponse(response => response.url().endsWith('/api/modules/traning/preferences') &&
        response.request().method() === 'PUT' && response.ok()),
      layout.getByRole('button', { name: 'Сохранить настройки', exact: true }).click(),
    ])
    assert.equal((await (await context.request.get(base + '/api/modules/traning/preferences')).json()).weeklyGoal, newGoal)
    await navigation.getByRole('link', { name: 'Шаблоны' }).click()
    await layout.getByRole('button', { name: 'Фильтры', exact: true }).click()
    const sheet = page.getByRole('dialog', { name: 'Фильтры' })
    await sheet.getByRole('combobox', { name: 'Сортировка шаблонов' }).waitFor()
    await sheet.getByRole('button', { name: 'Показать результаты' }).click()
    await sheet.waitFor({ state: 'hidden' })
    await navigation.getByRole('link', { name: 'Упражнения' }).click()
    await layout.getByRole('button', { name: 'Действия каталога' }).click()
    const actions = page.getByRole('dialog', { name: 'Действия каталога' })
    await actions.getByRole('menuitem', { name: 'Импорт JSON' }).click()
    await page.getByRole('dialog', { name: 'Импорт упражнений' }).getByRole('button', { name: 'Выбрать JSON' }).waitFor()
    await noOverflow()
    assert.deepEqual(failures, [])
  } finally {
    await browser.close()
  }
})
