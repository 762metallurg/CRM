import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

const settings = '/settings?section=integrations'
/** A token the stand-in accepts, for a bot of its own; one starting with 401 it refuses. */
const token = (prefix = '7') => `${prefix}${Date.now() % 1e9}:${'A'.repeat(35)}`
const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

test('connects a bot, keeping what was typed when the token is wrong, and disconnects it', async ({ page }) => {
  await signUp(page)
  await page.goto(settings)
  const telegram = card(page, 'Telegram-бот')
  const field = telegram.getByLabel('Токен бота')
  const connect = telegram.getByRole('button', { name: 'Підключити' })
  await expect(telegram.getByText('Не підключено')).toBeVisible()
  await expectAccessible(page)

  for (const wrong of ['not a token', token('401')]) {
    await field.fill(wrong)
    await connect.click()
    await expect(field).toHaveAccessibleDescription(/^Telegram не приймає цей токен\./)
    await expect(field).toHaveValue(wrong)
    await expect(field).toBeFocused()
  }
  await expectAccessible(page)

  const good = token()
  await field.fill(good)
  await field.press('Enter')
  const bot = `@test_${good.split(':')[0]}_bot`
  await expect(telegram.getByText(bot, { exact: true })).toBeVisible()
  await expect(field).toBeHidden()
  expect(page.url()).not.toContain(good)
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(good)
  await expectAccessible(page)

  await telegram.getByRole('button', { name: `Відключити ${bot}` }).click()
  const dialog = page.getByRole('dialog')
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Відключити' }).click()
  await expect(dialog).toBeHidden()
  await expect(telegram.getByText('Не підключено')).toBeVisible()
})

test('a test message from the simulator waits for an answer on Today', async ({ page }) => {
  await signUp(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Почніть із першого клієнта' })).toBeVisible()

  await page.goto(settings)
  const simulator = card(page, 'Симулятор')
  await simulator.getByRole('switch').check()
  await simulator.getByRole('button', { name: 'Надіслати тестове повідомлення' }).click()
  await expect(page.getByText(/^Надійшло тестове повідомлення/)).toBeVisible()
  await expect(simulator.getByRole('button', { name: /^Ще повідомлення/ })).toBeVisible()
  await expectAccessible(page)

  await page.getByRole('link', { name: 'Сьогодні' }).click()
  const waiting = page.getByRole('region', { name: /^Без відповіді/ })
  await expect(waiting.getByRole('heading')).toHaveText('Без відповіді1')
  await expect(waiting.getByRole('link')).toContainText('Невідомий')
  await expectAccessible(page)
  await waiting.getByRole('link').click()
  await expect(page).toHaveURL(/\/inbox\?chat=[0-9a-f-]{36}$/)
})

test('on a phone, settings lead to the integrations and everything fits', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await signUp(page)
  await page.goto('/settings')
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
  await page.getByRole('link', { name: /Інтеграції/ }).click()
  await card(page, 'Симулятор').getByRole('switch').check()
  await card(page, 'Симулятор').getByRole('button', { name: 'Надіслати тестове повідомлення' }).click()
  await expect(card(page, 'Симулятор').getByRole('button', { name: /^Ще повідомлення/ })).toBeVisible()
  expect(await fits()).toBe(true)
  await expectAccessible(page)

  await page.goto('/')
  await expect(page.getByRole('region', { name: /^Без відповіді/ })).toBeVisible()
  expect(await fits()).toBe(true)
  await expectAccessible(page)
})
