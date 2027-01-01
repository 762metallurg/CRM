import { expect, test } from '@playwright/test'
import { expectAccessible, post, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

test('reports show the pipeline and what has stalled, on a desktop and a phone', async ({ page }) => {
  await signUp(page)
  await page.goto('/reports')
  await expect(page.getByRole('heading', { name: 'Ще немає воронки' })).toBeVisible()

  await post(page, '/trpc/pipelines.ensure', {
    name: 'Основна воронка',
    stages: [
      { name: 'Нові', probability: 10 },
      { name: 'Пропозиція', probability: 50 },
    ],
  })
  const pipelines = await (await page.request.get('/trpc/pipelines.list')).json()
  const [first, second] = pipelines.result.data[0].stages
  const create = async (title: string, stageId: string, amount: number, currency = 'UAH') => {
    const made = await post(page, '/trpc/deals.create', { title, stageId, amount, currency })
    return (await made.json()).result.data.id as string
  }
  await create('Лендинг', first.id, 120_000_00)
  await create('Редизайн сайту', second.id, 480_000_00)
  await create('Export', first.id, 1_000_00, 'USD')
  const won = await create('Бот', second.id, 26_000_00)
  await post(page, '/trpc/deals.setStatus', { id: won, status: 'won' })

  await page.reload()
  const figure = (name: string) => page.locator('dt', { hasText: name }).locator('+ dd')
  await expect(figure('Вартість воронки')).toContainText('600')
  await expect(figure('Зважений прогноз')).toContainText('252')
  await expect(figure('Відсоток виграшу')).toContainText('100')
  await expect(page.getByText('Жодна угода не застоялася.')).toBeVisible()
  await expectAccessible(page)
  await page.screenshot({ path: 'test-results/reports-desktop.png', fullPage: true })

  await page.getByRole('combobox', { name: 'Валюта' }).selectOption('USD')
  await expect(figure('Вартість воронки')).toContainText('$')
  await expect(page).toHaveURL(/currency=USD/)

  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByRole('combobox', { name: 'Валюта' }).selectOption('UAH')
  await expect(figure('Вартість воронки')).toContainText('600')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await expectAccessible(page)
  await page.screenshot({ path: 'test-results/reports-phone.png', fullPage: true })

  await page.emulateMedia({ colorScheme: 'dark' })
  await page.evaluate(() => localStorage.removeItem('theme'))
  await page.reload()
  await expect(figure('Вартість воронки')).toContainText('600')
  await expectAccessible(page)
})
