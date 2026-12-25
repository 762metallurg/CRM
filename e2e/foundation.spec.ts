import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'

test.use({ locale: 'uk-UA' })

async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(violations).toEqual([])
}

test('sign up, switch language, sign out and back in', async ({ page }) => {
  const email = `e2e-${crypto.randomUUID()}@example.com`
  const password = 'correct-horse'

  await page.goto('/')
  await expect(page).toHaveURL('/login')
  await expectAccessible(page)

  await page.getByRole('button', { name: 'Ще немає облікового запису? Створити' }).click()
  await page.getByLabel('Ваше імʼя').fill('Олена')
  await page.getByLabel('Електронна пошта').fill(email)
  await page.getByLabel('Пароль').fill(password)
  await page.getByRole('button', { name: 'Зареєструватися' }).click()

  await expect(page.getByRole('heading', { name: 'Вітаємо, Олена' })).toBeVisible()
  await expectAccessible(page)

  await page.getByRole('button', { name: 'English' }).click()
  await expect(page.getByRole('heading', { name: 'Hello, Олена' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Hello, Олена' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')

  await page.getByRole('button', { name: 'Theme: Dark' }).click()
  await expectAccessible(page)

  await page.getByRole('link', { name: 'Deals' }).click()
  await expect(page.getByRole('heading', { name: 'Deals' })).toBeVisible()

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL('/login')
  await page.goto('/deals')
  await expect(page).toHaveURL('/login')

  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill('wrong-password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password.')

  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Hello, Олена' })).toBeVisible()
})

test('menu works on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 })
  await page.goto('/login')
  await page.getByRole('button', { name: 'Ще немає облікового запису? Створити' }).click()
  await page.getByLabel('Ваше імʼя').fill('Тарас')
  await page.getByLabel('Електронна пошта').fill(`phone-${crypto.randomUUID()}@example.com`)
  await page.getByLabel('Пароль').fill('correct-horse')
  await page.getByRole('button', { name: 'Зареєструватися' }).click()

  await page.getByRole('button', { name: 'Відкрити меню' }).click()
  await page.getByRole('link', { name: 'Контакти' }).click()
  await expect(page.getByRole('heading', { name: 'Контакти' })).toBeVisible()
  await expect(page.getByRole('dialog')).toBeHidden()
})
