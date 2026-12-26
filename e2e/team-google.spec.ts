import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, post, signUp } from './helpers.ts'

async function call(page: Page, path: string, input: unknown = {}) {
  const response = await post(page, `/trpc/${path}`, input)
  expect(response.ok(), path).toBe(true)
  return (await response.json()).result.data
}

test('a member cannot check Google, and their addresses are shared only by the owner', async ({ page, browser }) => {
  await signUp(page, 'Olha')
  const consent = Buffer.from(JSON.stringify({ email: 'team@gmail.example' })).toString('base64url')
  await page.context().addCookies([{ name: 'fake_google', value: consent, domain: '127.0.0.1', path: '/' }])
  await page.goto('/oauth/google/start')
  await expect(page).toHaveURL(/google=connected/)
  await expect(page.getByRole('button', { name: 'Check now' })).toBeVisible()

  const email = `e2e-${crypto.randomUUID()}@example.com`
  const { token } = await call(page, 'team.invite', { email })
  const context = await browser.newContext()
  const member = await context.newPage()
  const signedUp = await post(member, '/api/auth/sign-up/email', { name: 'Taras', email, password: 'correct-horse' })
  expect(signedUp.ok()).toBe(true)
  await call(member, 'team.accept', { token })

  await member.goto('/settings?section=integrations')
  await expect(member.getByText('team@gmail.example')).toBeVisible()
  await expect(member.getByRole('button', { name: 'Check now' })).toBeHidden()

  const { id } = await call(member, 'contacts.create', {
    name: 'Lead',
    channels: [{ kind: 'email', value: 'lead@client.example' }],
  })
  await member.goto(`/contacts?contact=${id}`)
  await expect(member.getByText('Not shared yet: the owner has to share it')).toBeVisible()
  await expect(member.getByRole('button', { name: /with the team/ })).toBeHidden()

  await page.goto(`/contacts?contact=${id}`)
  await expect(page.getByText('Not shared with the team yet')).toBeVisible()
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Share lead@client.example with the team' }).click()
  await expect(page.getByText('Not shared with the team yet')).toBeHidden()
  await member.reload()
  await expect(member.getByRole('textbox').or(member.getByText('lead@client.example')).first()).toBeVisible()
  await expect(member.getByText('Not shared yet')).toBeHidden()
  await context.close()
})

test('an invite page lets go of a bad link, takes a newer one, and can be left', async ({ page }) => {
  await signUp(page, 'Olha')
  const invite = () => call(page, 'team.invite', { email: `e2e-${crypto.randomUUID()}@example.com` })

  // Too long to be a token: refused outright, and not kept.
  await page.goto(`/invite#${'x'.repeat(150)}`)
  await expect(page.getByRole('alert')).toContainText('not valid')
  await page.getByRole('link', { name: 'Open Nytka' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()

  // A second link opened in the same tab replaces the first.
  await page.goto('/invite#nothing')
  await expect(page.getByRole('alert')).toContainText('not valid')
  const { token } = await invite()
  await page.goto(`/invite#${token}`)
  await expect(page.getByText('You are invited to join the team of Olha.')).toBeVisible()
  await page.getByRole('button', { name: 'Not now' }).click()

  await page.route('**/trpc/team.inviteInfo*', (route) => route.abort())
  await page.goto(`/invite#${(await invite()).token}`)
  await expect(page.getByRole('alert')).toContainText('Could not check')
  await page.getByRole('button', { name: 'Not now' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Today' })).toBeVisible()
})

test('an address the server refuses is said to be invalid', async ({ page }) => {
  await signUp(page)
  await page.goto('/settings?section=team')
  // Good enough for the form, not for the server.
  await page.getByLabel('Colleague’s email').fill('петро@example.com')
  await page.getByRole('button', { name: 'Create invite link' }).click()
  await expect(page.getByText('Enter a valid email address.')).toBeVisible()
})

test('a language that cannot be loaded leaves words on the screen, not keys', async ({ page }) => {
  await signUp(page)
  await page.goto('/')
  await page.route('**/assets/uk-*.js', (route) => route.abort())
  await page.goto('/settings')
  const reloaded = page.waitForEvent('load')
  await page.getByRole('button', { name: 'Українська' }).first().click()
  await reloaded
  // Reloaded once more for the chosen language, and drawn when that fails too.
  await expect(page.getByRole('button', { name: 'Українська' }).first()).toBeVisible()
  await page.unroute('**/assets/uk-*.js')
  await page.reload()
  await expect(page.getByRole('heading', { level: 1, name: 'Налаштування' })).toBeVisible()
})

test('offline, a language that is not there leaves the page and what was typed', async ({ page, context }) => {
  await signUp(page)
  await page.goto('/settings?section=team')
  const email = page.getByLabel('Colleague’s email')
  await email.fill('half-typed')
  await context.setOffline(true)
  await page.getByRole('button', { name: 'Українська' }).first().click()
  // Long enough for the load to fail; a reload would empty the field or lose the page.
  await page.waitForTimeout(1000)
  await expect(email).toHaveValue('half-typed')
  await context.setOffline(false)
})
