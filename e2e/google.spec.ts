import { expect, test } from '@playwright/test'
import { allowedGoogleEmails } from './google-emails.ts'
import { signUp } from './helpers.ts'

const [email = ''] = allowedGoogleEmails

/** Says who signs in at the stand-in for Google, which shares the app's cookie host name only. */
const consent = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')

test('an owner connects a listed Google account through the consent screen', async ({ page, context }) => {
  await signUp(page)
  await context.addCookies([{ name: 'fake_google', value: consent({ email }), domain: '127.0.0.1', path: '/' }])
  await page.goto('/oauth/google/start')
  await expect(page).toHaveURL(/\/settings\?.*google=connected/)
  const status = await page.request.get('/trpc/google.status')
  expect(await status.json()).toMatchObject({
    result: { data: { available: true, account: { email, needsReconnect: false } } },
  })
})

test('an address that is not listed is turned away', async ({ page, context }) => {
  await signUp(page)
  const value = consent({ email: 'stranger@gmail.example' })
  await context.addCookies([{ name: 'fake_google', value, domain: '127.0.0.1', path: '/' }])
  await page.goto('/oauth/google/start')
  await expect(page).toHaveURL(/\/settings\?.*google=not_allowed/)
})
