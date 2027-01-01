import { expect, type Page, test } from '@playwright/test'
import { allowedGoogleEmails } from './google-emails.ts'
import { expectAccessible, post, signUp } from './helpers.ts'

test.use({ locale: 'en-GB' })

const [, , email = ''] = allowedGoogleEmails
const fakeGoogle = `http://127.0.0.1:${Number(process.env.E2E_PORT ?? 3100) + 2000}`

async function createContact(page: Page, name: string, address: string) {
  const response = await post(page, '/trpc/contacts.create', { name, channels: [{ kind: 'email', value: address }] })
  expect(response.ok()).toBe(true)
  return (await response.json()).result.data.id as string
}

test('a meeting from the calendar appears on the right contact, on Today and in Tasks', async ({ page, context }) => {
  await signUp(page)
  const olha = await createContact(page, 'Olha Koval', 'olha@client.example')
  const other = await createContact(page, 'Petro Bondar', 'petro@client.example')
  // Tomorrow or later is upcoming at any time of day; one today shows on Today.
  const at = (days: number) => new Date(Date.now() + days * 86_400_000).toISOString()
  const meeting = (id: string, summary: string, days: number) => ({
    id,
    summary,
    start: { dateTime: at(days) },
    end: { dateTime: at(days + 1 / 48) },
    attendees: [{ email, self: true }, { email: 'olha@client.example' }],
    hangoutLink: 'https://meet.google.com/abc-defg-hij',
  })
  await page.request.post(`${fakeGoogle}/test/events?email=${email}`, {
    data: [meeting('now', 'Product demo', 0), meeting('next', 'Contract review', 2)],
  })
  const consent = Buffer.from(JSON.stringify({ email })).toString('base64url')
  await context.addCookies([{ name: 'fake_google', value: consent, domain: '127.0.0.1', path: '/' }])
  await page.goto('/oauth/google/start')
  await expect(page).toHaveURL(/google=connected/)

  // The sync runs as a job, a moment after connecting. The panel may ask for one list before it has finished
  // and for the next one after, so both are looked for on the same load.
  await expect(async () => {
    await page.goto(`/contacts?contact=${olha}`)
    const panel = page.getByRole('dialog')
    await expect(panel.getByRole('region', { name: 'Upcoming meetings' })).toContainText('Contract review', {
      timeout: 1000,
    })
    const entry = panel.getByRole('paragraph').filter({ hasText: 'Meeting: Product demo' })
    await expect(entry).toHaveCount(1, { timeout: 1000 })
  }).toPass()
  await expectAccessible(page)

  await page.goto(`/contacts?contact=${other}`)
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'Petro Bondar' })).toBeVisible()
  await expect(page.getByRole('dialog').getByText('Contract review')).toHaveCount(0)

  await page.goto('/')
  const today = page.getByRole('region', { name: /^Meetings today/ })
  await expect(today.getByRole('link', { name: /^Join: Product demo/ })).toHaveCount(1, { timeout: 5000 })
  const row = today.getByRole('button', { name: /Product demo/ })
  await row.focus()
  await page.keyboard.press('Enter')
  const details = page.getByRole('dialog', { name: 'Product demo' })
  await expect(details.getByRole('button', { name: 'Olha Koval' })).toBeVisible()
  await expectAccessible(page)
  await page.keyboard.press('Escape')
  await expect(row).toBeFocused()

  await page.goto('/tasks?view=calendar')
  // Late in the evening the meeting runs past midnight, and the calendar then shows it on both days.
  const inCalendar = page.getByRole('button', { name: /Meeting: .*Product demo/ }).first()
  await inCalendar.click()
  await expect(details).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(inCalendar).toBeFocused()
  await expectAccessible(page)
  await page.goto('/tasks?view=calendar&span=week')
  await expect(inCalendar).toBeVisible()
  await expectAccessible(page)

  await page.setViewportSize({ width: 390, height: 844 })
  await expect(inCalendar).toBeVisible()
  await expectAccessible(page)
})
