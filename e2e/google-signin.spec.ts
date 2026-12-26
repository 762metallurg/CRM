import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, post } from './helpers.ts'

/** Says who signs in at the stand-in for Google. */
async function atGoogle(page: Page, consent: object) {
  const value = Buffer.from(JSON.stringify(consent)).toString('base64url')
  await page.context().addCookies([{ name: 'fake_google', value, domain: '127.0.0.1', path: '/' }])
}

const newEmail = () => `e2e-${crypto.randomUUID()}@gmail.example`
const button = (page: Page) => page.getByRole('button', { name: 'Continue with Google' })

test('a new person signs in with Google and lands where they were heading', async ({ page }) => {
  await atGoogle(page, { email: newEmail(), name: 'Марія' })
  await page.goto('/login?redirect=%2Ftasks%3Fview%3Dcalendar')
  await expect(button(page)).toBeVisible()
  await expectAccessible(page)
  await button(page).click()
  await expect(page).toHaveURL(/\/tasks\?view=calendar$/)
  const me = await page.request.get('/trpc/identity.me')
  expect(await me.json()).toMatchObject({ result: { data: { role: 'owner', user: { name: 'Марія' } } } })
})

test('an address that has a password is sent to the password form, which keeps the way back', async ({ page }) => {
  const email = newEmail()
  const password = 'correct-horse'
  expect((await post(page, '/api/auth/sign-up/email', { name: 'Олена', email, password })).ok()).toBe(true)
  await page.context().clearCookies()
  await atGoogle(page, { email })

  await page.goto('/login?redirect=%2Ftasks')
  await button(page).click()
  await expect(page.getByRole('alert')).toContainText('already has an account with a password')
  await expectAccessible(page)
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).toHaveURL(/\/tasks$/)
})

test('an address from the URL bar cannot send anyone to another site', async ({ page }) => {
  await atGoogle(page, { email: newEmail() })
  await page.goto('/login?redirect=%2F%2Fevil.example')
  await button(page).click()
  await expect(page).toHaveURL(/^http:\/\/localhost:\d+\/$/)
})

test('the button works again on a page restored by Back from Google', async ({ page }) => {
  // Google never answers, so the button stays as it is while the browser is leaving.
  await page.route('**/api/auth/sign-in/social', (route) => route.fulfill({ json: { redirect: false } }))
  await page.goto('/login')
  await button(page).click()
  await expect(button(page)).toBeDisabled()
  // Headless browsers do not reliably keep a page in the back/forward cache, so say that it came from there.
  await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
  await expect(button(page)).toBeEnabled()
})
