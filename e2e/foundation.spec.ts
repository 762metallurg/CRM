import AxeBuilder from '@axe-core/playwright'
import { expect, type Locator, type Page, type Route, test } from '@playwright/test'

test.use({ locale: 'uk-UA' })

/** WCAG contrast of an element's border against its own background. axe does not check this (1.4.11). */
const borderContrast = (locator: Locator) =>
  locator.evaluate((element) => {
    const context = document.createElement('canvas').getContext('2d', { willReadFrequently: true })
    if (!context) throw new Error('no canvas')
    const luminance = (color: string) => {
      context.fillStyle = color
      context.fillRect(0, 0, 1, 1)
      const [r = 0, g = 0, b = 0] = [...context.getImageData(0, 0, 1, 1).data].map((channel) => {
        const c = channel / 255
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * r + 0.7152 * g + 0.0722 * b
    }
    const style = getComputedStyle(element)
    const [low = 0, high = 0] = [luminance(style.borderTopColor), luminance(style.backgroundColor)].sort(
      (a, b) => a - b,
    )
    return (high + 0.05) / (low + 0.05)
  })

async function register(page: Page, name: string) {
  await page.goto('/login')
  await page.getByRole('button', { name: 'Ще немає облікового запису? Створити' }).click()
  await page.getByLabel('Ваше імʼя').fill(name)
  await page.getByLabel('Електронна пошта').fill(`e2e-${crypto.randomUUID()}@example.com`)
  await page.getByLabel('Пароль').fill('correct-horse')
  await page.getByRole('button', { name: 'Зареєструватися' }).click()
  await expect(page.getByRole('heading', { name: 'Сьогодні' })).toBeVisible()
}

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
  await expect(page).toHaveTitle('Вхід · Nytka')
  expect(await borderContrast(page.getByLabel('Пароль'))).toBeGreaterThanOrEqual(3)

  await page.getByRole('button', { name: 'Ще немає облікового запису? Створити' }).click()
  await page.getByLabel('Ваше імʼя').fill('Олена')
  await page.getByLabel('Електронна пошта').fill(email)
  await page.getByLabel('Пароль').fill(password)
  await page.getByRole('button', { name: 'Зареєструватися' }).click()

  await expect(page.getByRole('heading', { name: 'Сьогодні' })).toBeVisible()
  await expectAccessible(page)

  await expect(page).toHaveTitle('Сьогодні · Nytka')
  await page.getByRole('button', { name: 'English' }).click()
  await expect(page).toHaveTitle('Today · Nytka')
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
  await expect(page.locator('html')).toHaveAttribute('lang', 'en')

  await page.getByRole('button', { name: 'Theme: Dark' }).click()
  await expectAccessible(page)

  await page.getByRole('link', { name: 'Settings' }).click()
  await expect(page).toHaveTitle('Settings · Nytka')
  // Sidebar and page each have a toggle; both must follow a change made through either.
  await page.getByRole('main').getByRole('button', { name: 'Theme: Light' }).click()
  await expect(page.getByRole('button', { name: 'Theme: Dark' })).toHaveCount(2)
  await page.getByRole('navigation').getByRole('button', { name: 'Theme: Dark' }).click()
  await expect(page.getByRole('button', { name: 'Theme: Light' })).toHaveCount(2)
  expect(await borderContrast(page.getByRole('main').getByRole('button', { name: 'English' }))).toBeGreaterThanOrEqual(
    3,
  )

  await page.getByRole('link', { name: 'Deals' }).click()
  await expect(page.getByRole('heading', { name: 'Deals' })).toBeVisible()

  await page.getByRole('button', { name: 'Sign out' }).click()
  await expect(page).toHaveURL('/login')
  await page.goto('/deals')
  await expect(page).toHaveURL('/login')

  await page.getByLabel('Email').fill(email)
  await expect(page).toHaveTitle('Sign in · Nytka')
  expect(await borderContrast(page.getByLabel('Password'))).toBeGreaterThanOrEqual(3)
  await page.getByLabel('Password').fill('wrong-password')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('alert')).toHaveText('Wrong email or password.')

  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Today' })).toBeVisible()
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
  await expect(page.getByRole('dialog', { name: 'Nytka' })).toBeVisible()
  await expectAccessible(page)
  await page.getByRole('link', { name: 'Контакти' }).click()
  await expect(page.getByRole('heading', { name: 'Контакти' })).toBeVisible()
  await expect(page.getByRole('dialog')).toBeHidden()
})

test('stays signed in and says so when sign-out fails', async ({ page }) => {
  await register(page, 'Ірина')
  const signOut = page.getByRole('button', { name: 'Вийти' })

  for (const fail of [
    (route: Route) => route.abort('internetdisconnected'),
    (route: Route) => route.fulfill({ status: 500, json: {} }),
  ]) {
    await page.route('**/api/auth/sign-out', fail)
    await signOut.click()
    await expect(page.getByRole('alert')).toContainText('Не вдалося вийти')
    await expect(page).toHaveURL('/')
    await page.unroute('**/api/auth/sign-out')
  }

  await signOut.click()
  await expect(page).toHaveURL('/login')
})

test('explains an unknown address and links home', async ({ page }) => {
  await page.goto('/no-such-page')
  await expect(page.getByRole('heading', { name: 'Сторінку не знайдено' })).toBeVisible()
  await expect(page).toHaveTitle('Сторінку не знайдено · Nytka')
  await expectAccessible(page)
  await page.getByRole('link', { name: 'На головну' }).click()
  await expect(page).toHaveURL('/login')
})

test('sends a signed-in visitor on from the sign-in page', async ({ page }) => {
  await register(page, 'Марко')
  await page.goto('/login')
  await expect(page).toHaveURL('/')

  // If the check itself fails, the form must still be there.
  await page.route('**/trpc/**', (route) => route.fulfill({ status: 500, json: {} }))
  await page.goto('/login')
  await expect(page.getByRole('heading', { name: 'Вхід' })).toBeVisible()
  await expect(page).toHaveURL('/login')
})

test('explains what is wrong with the form', async ({ page }) => {
  await page.goto('/login')
  const submit = page.getByRole('button', { name: 'Увійти', exact: true })
  await page.getByLabel('Електронна пошта').fill('olena@example.com')
  await page.getByLabel('Пароль').fill('short')
  await submit.click()
  await expect(page.getByRole('alert')).toHaveText('Перевірте пошту та пароль.')

  await page.getByLabel('Пароль').fill('a'.repeat(129))
  await submit.click()
  await expect(page.getByRole('alert')).toHaveText('Пароль може містити щонайбільше 128 символів.')
})

test.describe('on a touch screen', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } })

  // iOS Safari zooms into a focused field with smaller text. Chromium does not, so the size is what is checked.
  test('fields are large enough for iOS not to zoom into them', async ({ page }) => {
    await page.goto('/login')
    await expect(page.getByLabel('Електронна пошта')).toHaveCSS('font-size', '16px')
    await expect(page.getByLabel('Пароль')).toHaveCSS('font-size', '16px')
  })
})
