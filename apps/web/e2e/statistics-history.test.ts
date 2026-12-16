/// <reference lib="dom" />
import { test, expect, login } from './fixtures'

test('просматривает длинную историю с ограниченным DOM и повторно загружает дальние блоки', async ({
  page,
  account,
}) => {
  const auth = await page.request.post('http://localhost:8080/auth/login', {
    data: account,
  })
  expect(auth.ok()).toBe(true)
  const { accessToken } = await auth.json()
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow' }).format(
    new Date()
  )
  const oldest = `${Number(today.slice(0, 4)) - 20}-${today.slice(5)}`
  for (const date of [oldest, today]) {
    const saved = await page.request.put(`http://localhost:8080/sleep-records/${date}`, {
      headers: { authorization: `Bearer ${accessToken}` },
      data: { wakeTime: `${date} 07:00`, napDuration: 30 },
    })
    expect(saved.ok()).toBe(true)
  }
  await login(page, account)
  const requested: string[] = []
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/statistics') requested.push(request.url())
  })
  await page.goto('/statistics')
  const history = page.getByRole('region', { name: 'История сна и привычек' })
  const table = page.getByRole('table', { name: 'Статистика сна и привычек' })
  const todayButton = page.getByRole('button', { name: 'Сегодня', includeHidden: true })
  await expect(page.getByRole('radio', { name: 'Недели', exact: true })).toHaveAttribute('aria-checked', 'true')
  await page.getByRole('radio', { name: 'Дни', exact: true }).click()
  await expect(page.getByRole('row', { name: /Подъём/ })).toContainText('07:00')
  await expect(todayButton).toBeDisabled()
  const initialRequests = () =>
    requested.filter((url) => new URL(url).searchParams.get('toExclusive')! > today)
      .length
  const before = initialRequests()
  const first = await history.evaluate((element) => (element as HTMLElement).scrollLeft)
  const headers = table.getByRole('columnheader')
  const columnWidth = await headers.last().evaluate(cell => cell.getBoundingClientRect().width)
  const labelWidth = await headers.first().evaluate(cell => cell.getBoundingClientRect().width)
  for (let block = 0; block < 5; block++) {
    const lastColumn = Number(
      await table.getByRole('columnheader').last().getAttribute('aria-colindex')
    )
    await history.evaluate((element, distance) => {
      element.scrollLeft -= distance
    }, 48 * columnWidth)
    await expect
      .poll(async () =>
        Number(await table.getByRole('columnheader').last().getAttribute('aria-colindex'))
      )
      .toBeLessThan(lastColumn)
    await expect(history.getByRole('status')).toHaveCount(0)
    await expect(history.getByRole('alert')).toHaveCount(0)
  }
  expect(
    await history.evaluate((element) => (element as HTMLElement).scrollLeft)
  ).toBeLessThan(first - columnWidth * 100)
  const viewportWidth = await history.evaluate(element => element.clientWidth)
  expect(await table.getByRole('columnheader').count()).toBeLessThanOrEqual(
    Math.ceil((viewportWidth - labelWidth) / columnWidth) + 8
  )
  await expect(todayButton).toBeEnabled()
  await todayButton.click()
  await expect.poll(initialRequests).toBeGreaterThan(before)
  await expect(page.getByRole('row', { name: /Подъём/ })).toContainText('07:00')
  await expect(todayButton).toBeDisabled()
  await history.evaluate((element, distance) => {
    element.scrollLeft -= distance
  }, 48 * columnWidth)
  await expect(todayButton).toBeEnabled()
  await page.getByRole('radio', { name: 'Недели', exact: true }).click()
  await expect(todayButton).toBeDisabled()
  await expect(page.getByRole('row', { name: /Подъём/ })).toContainText('07:00')
  await history.focus()
  await page.keyboard.press('ArrowLeft')
  await expect(todayButton).toBeEnabled()
  await page.getByRole('radio', { name: 'Дни', exact: true }).click()
  await expect(todayButton).toBeDisabled()
  await expect(page.getByRole('button', { name: today, exact: true })).toBeVisible()
  await page.getByRole('radio', { name: 'Годы', exact: true }).click()
  await expect(table).toHaveAttribute('aria-colcount', '22')
  await expect(history.getByRole('status')).toHaveCount(0)
  await expect(page.getByRole('row', { name: /Подъём/ })).toContainText('07:00')
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('radio', { name: 'Дни', exact: true }).click()
  await expect(page.getByRole('row', { name: /Подъём/ })).toContainText('07:00')
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
  ).toBe(true)
  await history.focus()
  const right = await history.evaluate((element) => (element as HTMLElement).scrollLeft)
  await page.keyboard.press('ArrowLeft')
  await expect
    .poll(() => history.evaluate((element) => (element as HTMLElement).scrollLeft))
    .toBeLessThan(right)
  await expect(todayButton).toBeEnabled()
  await history.evaluate((element, distance) => {
    element.scrollLeft += distance
  }, columnWidth / 2)
  await expect(todayButton).toBeDisabled()
  const bounds = await history.boundingBox()
  await page.mouse.move(bounds!.x + 200, bounds!.y + 80)
  await page.mouse.down()
  await page.mouse.move(bounds!.x + 300, bounds!.y + 80)
  await page.mouse.up()
  await expect
    .poll(() => history.evaluate((element) => (element as HTMLElement).scrollLeft))
    .toBeLessThan(right - 80)
})
