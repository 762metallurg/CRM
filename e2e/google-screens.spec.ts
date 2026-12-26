import { expect, type Page, test } from '@playwright/test'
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
  await expect(google.getByText('Members of the team see mail and meetings only')).toBeVisible()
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
  // Made up by the simulator, through the same code that saves copied mail.
  await call(page, 'email.simulate', {
    contactId: contact.id,
    subject: 'Commercial offer',
    text: 'First line.\n\n<b>not markup</b>',
  })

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
  await expect(thread.getByText('Simulator · iryna@irys.example')).toBeVisible()
  await expect(thread.getByText('@iryna')).toHaveCount(0)
  await expect(thread.getByText('<b>not markup</b>')).toBeVisible()
  await expect(thread.getByText('From iryna@irys.example')).toBeVisible()
  const composer = page.getByRole('textbox', { name: 'Message' })
  await expect(composer).toBeFocused()
  await expect(thread.getByText('Your reply goes to iryna@irys.example')).toBeVisible()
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

test('a new email and a reply reach Gmail', async ({ page }) => {
  await connect(page, 'compose@gmail.example')
  const contact = await call(page, 'contacts.create', {
    name: 'Denys',
    channels: [{ kind: 'email', value: 'denys@client.example' }],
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

  // A request that never gets through keeps the text, and the next attempt carries the same key.
  const keys: string[] = []
  page.on('request', (request) => {
    if (request.url().includes('/trpc/email.send')) keys.push(request.postData() ?? '')
  })
  await page.route('**/trpc/email.send*', (route) => route.abort(), { times: 1 })
  await dialog.getByLabel('Message').press('Control+Enter')
  await expect(dialog.getByRole('alert')).toContainText('Your text is kept')
  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText('Email to Denys is on its way')).toBeVisible()
  expect(keys).toHaveLength(2)
  expect(keys[1]).toBe(keys[0])

  await page.goto('/inbox?filter=email')
  await page.getByRole('list', { name: 'Chats' }).getByRole('link', { name: /Denys/ }).click()
  const thread = page.getByRole('region', { name: 'Denys' })
  await expect(thread.getByText('Gmail · denys@client.example')).toBeVisible()
  await expect(thread.getByText('Offer', { exact: true })).toBeVisible()
  const sent = page.getByRole('group', { name: 'Messages' }).getByRole('listitem')
  await expect(sent).toHaveCount(1)
  await expect(sent.first()).toHaveAttribute('data-status', 'sent')

  const composer = page.getByRole('textbox', { name: 'Message' })
  await expect(composer).toHaveAttribute('maxlength', '20000')
  await composer.fill('And one more thing.')
  await composer.press('Control+Enter')
  await expect(sent).toHaveCount(2)
  await expect(sent.nth(1)).toHaveAttribute('data-status', 'sent')
  await expect(sent.nth(1)).toContainText('To denys@client.example')

  // Copying the mailbox afterwards finds both and adds neither again.
  const checked = async () =>
    (await (await page.request.get('/trpc/google.status')).json()).result.data.account.lastSyncedAt
  const before = await checked()
  await call(page, 'google.syncNow')
  await expect.poll(checked).not.toBe(before)
  await page.reload()
  await expect(sent).toHaveCount(2)
  await expect(page.getByRole('list', { name: 'Chats' }).getByRole('link')).toHaveCount(1)
})

test('the command menu writes an email, to a different contact after a failure', async ({ page }) => {
  await signUp(page)
  await page.goto('/')
  // With no Google account, the simulator takes the letter.
  await call(page, 'integrations.enableSimulator')
  await call(page, 'contacts.create', { name: 'Denys', channels: [{ kind: 'email', value: 'denys@client.example' }] })
  const other = await call(page, 'contacts.create', {
    name: 'Olha',
    channels: [{ kind: 'email', value: 'olha@client.example' }],
  })

  await page.reload()
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.keyboard.press('Control+k')
  await page.getByRole('combobox').fill('New email')
  await page.getByRole('option', { name: 'New email' }).click()
  const dialog = page.getByRole('dialog', { name: 'New email' })
  await expect(dialog.getByText('nothing is really sent')).toBeVisible()
  await dialog.getByLabel('Contact').fill('Den')
  await expect(dialog.getByRole('button', { name: /Denys/ })).toBeVisible()
  await dialog.getByLabel('Contact').press('Enter')
  await expect(dialog.getByLabel('Subject')).toBeFocused()
  await dialog.getByLabel('Subject').fill('Invoice')
  await dialog.getByLabel('Message').fill('Attached below.')

  // The server gets the first letter, but its answer is lost on the way back.
  await page.route(
    '**/trpc/email.send*',
    async (route) => {
      await route.fetch()
      await route.abort()
    },
    { times: 1 },
  )
  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog.getByRole('alert')).toContainText('Your text is kept')
  await dialog.getByRole('button', { name: 'Choose another contact' }).click()
  await expect(dialog.getByRole('alert')).toHaveCount(0)
  await dialog.getByLabel('Contact').fill('Olh')
  await expect(dialog.getByRole('button', { name: /Olha/ })).toBeVisible()
  await dialog.getByLabel('Contact').press('Enter')
  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog).toBeHidden()

  const found = await page.request.get(
    `/trpc/conversations.list?input=${encodeURIComponent(JSON.stringify({ filter: 'email' }))}`,
  )
  const threads = (await found.json()).result.data.items
  expect(threads).toHaveLength(2)
  expect(threads[0]).toMatchObject({ contactId: other.id, subject: 'Invoice' })
})

test('an address mail cannot go to is said, and nothing is sent', async ({ page }) => {
  await signUp(page)
  await call(page, 'integrations.enableSimulator')
  const contact = await call(page, 'contacts.create', {
    name: 'Олена',
    channels: [{ kind: 'email', value: 'олена@пошта.укр' }],
  })
  await page.goto(`/contacts?contact=${contact.id}`)
  await page.getByRole('button', { name: 'Email', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'New email' })
  await dialog.getByLabel('Subject').fill('Offer')
  await dialog.getByLabel('Message').fill('Hello')
  await dialog.getByRole('button', { name: 'Send' }).click()
  await expect(dialog.getByRole('alert')).toContainText('cannot be sent to this address')
})
