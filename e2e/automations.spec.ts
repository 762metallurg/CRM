import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const fits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)

test('a rule for new leads turns a test message into a contact, a deal and a task', async ({ page }) => {
  // Longer than usual: the rule's job is delayed on purpose, and the wait for it alone may take 40 s.
  test.setTimeout(75_000)
  await signUp(page)
  // Gives the workspace its pipeline, which the new deal goes into.
  await page.goto('/deals')
  await expect(page.getByText('Кваліфіковані').first()).toBeVisible()

  await page.goto('/automations')
  await expect(page.getByRole('heading', { name: 'Правил ще немає' })).toBeVisible()
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Новий лід із Telegram' }).click()
  await expect(page.getByLabel('Назва правила')).toHaveValue('Новий лід із Telegram')
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Зберегти' }).click()
  await expect(page.getByText('Правило збережено')).toBeVisible()
  await expect(page.getByRole('switch', { name: 'Увімкнути правило «Новий лід із Telegram»' })).toBeChecked()

  await page.goto('/settings?section=integrations')
  const simulator = card(page, 'Симулятор')
  await simulator.getByRole('switch').check()
  await simulator.getByRole('button', { name: 'Надіслати тестове повідомлення' }).click()
  await expect(page.getByText(/^Надійшло тестове повідомлення/)).toBeVisible()

  // The job waits a few seconds, so that an Undo can overtake it; the log asks again by itself.
  await page.goto('/automations')
  const log = card(page, 'Журнал запусків')
  await expect(log.getByText('Успішно')).toBeVisible({ timeout: 40_000 })
  await expectAccessible(page)
  await log.getByRole('link', { name: 'Відкрити чат' }).click()
  await expect(page).toHaveURL(/\/inbox\?chat=/)

  await page.goto('/tasks')
  await expect(page.getByText('Відповісти новому ліду')).toBeVisible()
})

test('a rule is edited, switched off, deleted and brought back, also on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await signUp(page)
  await page.goto('/automations')
  await page.getByRole('button', { name: 'Угода без руху' }).click()
  const days = page.getByLabel('Днів без активності')
  await days.fill('0')
  await page.getByRole('button', { name: 'Зберегти' }).click()
  await expect(days).toHaveAccessibleDescription('Ціле число від 1 до 90.')
  await days.fill('1')
  await page.getByRole('button', { name: 'Зберегти' }).click()
  await expect(page.getByText('Правило збережено')).toBeVisible()
  expect(await fits(page)).toBe(true)
  await expectAccessible(page)

  await page.getByRole('button', { name: 'Правила' }).click()
  await expect(page.getByText('1 день без активності → створити завдання')).toBeVisible()
  const toggle = page.getByRole('switch', { name: 'Увімкнути правило «Угода без руху»' })
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  expect(await fits(page)).toBe(true)
  await expectAccessible(page)

  await page.getByRole('button', { name: /^Угода без руху/ }).click()
  await page.getByRole('button', { name: 'Видалити правило' }).click()
  await expect(page.getByRole('heading', { name: 'Правил ще немає' })).toBeVisible()
  await page.getByRole('button', { name: 'Повернути' }).click()
  await expect(page.getByLabel('Назва правила')).toHaveValue('Угода без руху')
})
