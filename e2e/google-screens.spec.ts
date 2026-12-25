import { expect, type Page, test } from '@playwright/test'
import { createDb } from '../apps/server/src/platform/db.ts'
import { testDatabaseUrl } from '../apps/server/src/test/database.ts'
import { seedMailThread } from '../apps/server/src/test/seed-mail.ts'
import { expectAccessible, post, signUp } from './helpers.ts'

const settings = '/settings?section=integrations'
const card = (page: Page) => page.getByRole('region', { name: 'Google: Gmail and Calendar', exact: true })

async function call(page: Page, path: string, input: unknown = {}) {
  const response = await post(page, `/trpc/${path}`, input)
  expect(response.ok(), path).toBe(true)
  return (await response.json()).result.data
}

/** Says who signs in at the stand-in for Google, and what they allow. */
async function consent(page: Page, email: string, scopes?: string[]) {
  const value = Buffer.from(JSON.stringify({ email, scopes })).toString('base64url')
  await page.context().addCookies([{ name: 'fake_google', value, domain: '127.0.0.1', path: '/' }])
}

async function connect(page: Page, email: string) {
  await signUp(page)
  await consent(page, email)
  await page.goto('/oauth/google/start')
  await expect(page).toHaveURL(/google=connected/)
}

test('the card connects, checks and disconnects Google', async ({ page }) => {
  await signUp(page)
  await page.goto(settings)
  const google = card(page)
  await expect(google.getByText('Only Google accounts on this server’s list')).toBeVisible()
  await expect(google.getByText('Everyone in this workspace can read')).toBeVisible()
  await expectAccessible(page)

  await consent(page, 'card@gmail.example')
  await google.getByRole('link', { name: 'Connect Google' }).click()
  await expect(google.getByRole('status').filter({ hasText: 'Google is connected.' })).toBeVisible()
  await expect(google.getByText('card@gmail.example')).toBeVisible()
  await expect(google.getByText('Allowed', { exact: true })).toHaveCount(3)
  await google.getByRole('button', { name: 'Dismiss' }).click()
  await expect(page).not.toHaveURL(/google=/)
  await expectAccessible(page)

  await google.getByRole('button', { name: 'Check now' }).click()
  await expect(google.getByRole('button', { name: 'Check now' })).toBeEnabled()

  await google.getByRole('button', { name: 'Disconnect Google' }).click()
  const dialog = page.getByRole('dialog')
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Disconnect' }).click()
  await expect(dialog).toBeHidden()
  await expect(google.getByRole('link', { name: 'Connect Google' })).toBeVisible()
})

test('a partial grant says what is off, and a refused address says why', async ({ page }) => {
  await signUp(page)
  await consent(page, 'stranger@gmail.example')
  await page.goto('/oauth/google/start')
  await expect(card(page).getByRole('alert')).toContainText('not on this server’s list')

  await consent(page, 'partial@gmail.example', ['https://www.googleapis.com/auth/gmail.readonly'])
  await page.goto('/oauth/google/start')
  await expect(card(page).getByText('Not allowed', { exact: true })).toHaveCount(2)
  await expect(card(page).getByRole('link', { name: 'Connect Google again' })).toBeVisible()
  await expectAccessible(page)
})

test('mail threads show their subject and address, and can be told from chats', async ({ page }) => {
  await connect(page, 'inbox@gmail.example')
  await call(page, 'integrations.enableSimulator')
  await call(page, 'conversations.simulate', { sender: { name: 'Назар' }, text: 'Добрий день' })
  const contact = await call(page, 'contacts.create', {
    name: 'Ірина Шевчук',
    channels: [{ kind: 'email', value: 'iryna@irys.example' }],
  })
  const db = createDb(testDatabaseUrl(`nytka_e2e${process.env.TEST_DB_SUFFIX ?? ''}`))
  await seedMailThread(db, {
    contactId: contact.id,
    name: 'Ірина Шевчук',
    address: 'iryna@irys.example',
    subject: 'Commercial offer',
    text: 'First line.\n\n<b>not markup</b>',
  })
  await db.$client.end()

  await page.goto('/inbox')
  const chats = page.getByRole('list', { name: 'Chats' })
  await expect(chats.getByRole('link')).toHaveCount(2)
  await page.getByRole('button', { name: 'Telegram' }).click()
  await expect(chats.getByRole('link')).toHaveCount(1)
  await expect(chats).toContainText('Назар')
  await page.getByRole('button', { name: 'Email' }).click()
  await expect(page).toHaveURL(/filter=email/)
  await expect(chats.getByRole('link')).toHaveCount(1)
  await expect(chats.getByRole('link')).toContainText('Commercial offer')

  await chats.getByRole('link').press('Enter')
  const thread = page.getByRole('region', { name: 'Ірина Шевчук' })
  await expect(thread.getByText('Gmail · iryna@irys.example')).toBeVisible()
  await expect(thread.getByText('@iryna')).toHaveCount(0)
  await expect(thread.getByText('<b>not markup</b>')).toBeVisible()
  await expect(thread.getByText('From iryna@irys.example')).toBeVisible()
  const composer = page.getByRole('textbox', { name: 'Message' })
  await expect(composer).toBeFocused()
  await expect(composer).toHaveAttribute('placeholder', 'Reply by email…')
  await composer.fill('Thank you')
  await composer.press('Enter')
  await expect(composer).toHaveValue('Thank you\n')
  await expectAccessible(page)
  await composer.press('Control+Enter')
  await expect(composer).toHaveValue('')
  await expect(page.getByRole('group', { name: 'Messages' })).toContainText('Thank you')

  await page.setViewportSize({ width: 375, height: 800 })
  await expect(composer).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
  await expectAccessible(page)
})

test('a new email is written from a contact, or from the command menu', async ({ page }) => {
  await connect(page, 'compose@gmail.example')
  const contact = await call(page, 'contacts.create', {
    name: 'Denys',
    channels: [{ kind: 'email', value: 'denys@client.example' }],
  })
  // The server's `email.send` is not part of this change: what the screen sends is checked against the schema.
  const sent: Record<string, string>[] = []
  await page.route('**/trpc/email.send', (route) => {
    sent.push(route.request().postDataJSON())
    return sent.length === 1 ? route.abort() : route.fulfill({ json: { result: { data: {} } } })
  })

  await page.goto(`/contacts?contact=${contact.id}`)
  await page.getByRole('button', { name: 'Email', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New email' })
  await expect(dialog.getByText('Denys · denys@client.example')).toBeVisible()
  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog.getByText('Enter a subject.')).toBeVisible()
  await dialog.getByLabel('Subject').fill('Offer')
  await dialog.getByLabel('Message').fill('Hello\n\nHere it is.')
  await expectAccessible(page)
  await dialog.getByLabel('Message').press('Control+Enter')
  await expect(dialog.getByRole('alert')).toContainText('Your text is kept')
  await expect(dialog.getByLabel('Subject')).toHaveValue('Offer')
  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Email to Denys is on its way')).toBeVisible()
  expect(sent[1]).toEqual(sent[0])
  expect(sent[0]).toMatchObject({
    contactId: contact.id,
    to: 'denys@client.example',
    subject: 'Offer',
    text: 'Hello\n\nHere it is.',
  })

  await page.goto('/')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.keyboard.press('Control+k')
  await page.getByRole('combobox').fill('New email')
  await page.getByRole('option', { name: 'New email' }).click()
  const picker = page.getByRole('dialog', { name: 'New email' })
  await picker.getByLabel('Contact').fill('Den')
  await expect(picker.getByRole('button', { name: /Denys/ })).toBeVisible()
  await picker.getByLabel('Contact').press('Enter')
  await expect(picker.getByLabel('Subject')).toBeFocused()
  await expect(picker.getByText('Denys · denys@client.example')).toBeVisible()

  // A failed send may still have reached the server: the same letter to someone else must not share its key.
  const other = await call(page, 'contacts.create', {
    name: 'Olha',
    channels: [{ kind: 'email', value: 'olha@client.example' }],
  })
  sent.length = 0
  await picker.getByLabel('Subject').fill('Invoice')
  await picker.getByLabel('Message').fill('Attached below.')
  await picker.getByRole('button', { name: 'Send' }).click()
  await expect(picker.getByRole('alert')).toContainText('Your text is kept')
  await picker.getByRole('button', { name: 'Choose another contact' }).click()
  await expect(picker.getByRole('alert')).toHaveCount(0)
  await picker.getByLabel('Contact').fill('Olh')
  await expect(picker.getByRole('button', { name: /Olha/ })).toBeVisible()
  await picker.getByLabel('Contact').press('Enter')
  await picker.getByRole('button', { name: 'Send' }).click()
  await expect(picker).toBeHidden()
  expect(sent[1]).toMatchObject({ contactId: other.id, to: 'olha@client.example', subject: 'Invoice' })
  expect(sent[1]?.clientKey).not.toBe(sent[0]?.clientKey)
})
