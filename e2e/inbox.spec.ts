import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, post, signUp } from './helpers.ts'

async function call(page: Page, path: string, input: unknown = {}) {
  const response = await post(page, `/trpc/${path}`, input)
  expect(response.ok(), path).toBe(true)
  return (await response.json()).result.data
}

/** A signed-in English workspace with the simulator on. */
async function setUp(page: Page) {
  await signUp(page)
  await page.goto('/')
  await call(page, 'integrations.enableSimulator')
}

const incoming = (page: Page, name: string, text: string, username?: string) =>
  call(page, 'conversations.simulate', { sender: { name, username }, text })

const chats = (page: Page) => page.getByRole('list', { name: 'Chats' })
const messages = (page: Page) => page.getByRole('group', { name: 'Messages' })
const composer = (page: Page) => page.getByRole('textbox', { name: 'Message' })
const details = (page: Page) => page.getByRole('complementary', { name: 'Contact details' })

test('a message arrives live, is read on opening, and a reply is sent', async ({ page }) => {
  await setUp(page)
  await page.goto('/inbox')
  await expect(page.getByRole('heading', { name: 'No messages yet' })).toBeVisible()

  await incoming(page, 'Назар', 'Добрий день')
  const row = chats(page).getByRole('link', { name: /Назар/ })
  await expect(row).toContainText('1 unread message')
  const nav = page.getByRole('navigation', { name: 'Main' }).getByRole('link', { name: /Inbox/ })
  await expect(nav).toContainText('1 unread chat')
  await expect(page.getByRole('status').filter({ hasText: 'New message from Назар: Добрий день' })).toBeAttached()

  await row.click()
  await expect(page).toHaveURL(/chat=/)
  await expect(messages(page)).toContainText('Добрий день')
  await expect(row).not.toContainText('unread')
  await expect(nav).not.toContainText('unread')

  await composer(page).fill('Вітаю!')
  await composer(page).press('Enter')
  const reply = messages(page).getByRole('listitem').filter({ hasText: 'Вітаю!' })
  await expect(reply).toHaveAttribute('data-status', 'sent')
  await expect(reply).toHaveCount(1)
  await expect(composer(page)).toHaveValue('')

  await incoming(page, 'Ірина', 'Друге питання')
  await expect(chats(page).getByRole('link')).toHaveCount(2)
  await expectAccessible(page)

  // A draft stays with its chat.
  await composer(page).fill('Чернетка')
  await chats(page).getByRole('link', { name: /Ірина/ }).click()
  await expect(composer(page)).toHaveValue('')
  await row.click()
  await expect(composer(page)).toHaveValue('Чернетка')

  await page.getByRole('button', { name: /^Unanswered/ }).click()
  await expect(page).toHaveURL(/filter=unanswered/)
  await expect(chats(page).getByRole('link')).toHaveCount(1)
})

test('a message that was not sent says why and can be sent again', async ({ page }) => {
  await setUp(page)
  await incoming(page, 'Назар', 'Добрий день')
  await page.goto('/inbox')
  await chats(page).getByRole('link', { name: /Назар/ }).click()

  await page.route('**/trpc/conversations.send*', (route) => route.abort())
  await composer(page).fill('Відповідь, яку не можна загубити')
  await page.getByRole('button', { name: 'Send' }).click()
  const bubble = messages(page).getByRole('listitem').filter({ hasText: 'яку не можна загубити' })
  await expect(bubble).toHaveAttribute('data-status', 'failed')
  await expect(bubble.getByRole('alert')).toContainText('Check your connection')
  await expect(chats(page)).toContainText('Not sent:')

  await page.unroute('**/trpc/conversations.send*')
  await bubble.getByRole('button', { name: 'Retry' }).click()
  await expect(bubble).toHaveAttribute('data-status', 'sent')
  await expect(chats(page)).not.toContainText('Not sent:')

  // Disconnected while the chat is open: the text is kept and the chat becomes read-only.
  const [account] = await (await page.request.get('/trpc/integrations.list')).json().then((r) => r.result.data)
  await call(page, 'integrations.disconnect', { id: account.id })
  await composer(page).fill('Запізно')
  await composer(page).press('Enter')
  const late = messages(page).getByRole('listitem').filter({ hasText: 'Запізно' })
  await expect(late.getByRole('alert')).toContainText('The account is disconnected')
  await expect(composer(page)).toHaveCount(0)
  await expect(page.getByText('the chat can be read but not answered')).toBeVisible()
  await expect(page.getByRole('link', { name: 'Open integrations' })).toHaveAttribute('href', /section=integrations/)
  await expectAccessible(page)
})

test('an unknown sender becomes a contact, or is linked to one', async ({ page }) => {
  await setUp(page)
  await call(page, 'contacts.create', { name: 'Назар Петренко' })
  await incoming(page, 'Назар', 'Скільки коштує лендинг?', 'nazar_p')
  await incoming(page, 'Оксана', 'Привіт')
  await page.goto('/inbox')

  await chats(page)
    .getByRole('link', { name: /Оксана/ })
    .click()
  await details(page).getByRole('button', { name: 'Create contact' }).click()
  const dialog = page.getByRole('dialog', { name: 'New contact' })
  await expect(dialog.getByRole('textbox', { name: 'Name' })).toHaveValue('Оксана')
  await dialog.getByRole('textbox', { name: 'Name' }).fill('Оксана Бойко')
  await dialog.getByRole('button', { name: 'Create' }).click()
  await expect(details(page).getByRole('button', { name: 'Open Оксана Бойко' })).toBeVisible()
  await expect(chats(page).getByRole('link', { name: /Оксана Бойко/ })).toBeVisible()

  await chats(page).getByRole('link', { name: /Назар/ }).click()
  await details(page).getByRole('button', { name: 'Link to Назар Петренко' }).click()
  await expect(details(page).getByRole('button', { name: 'Open Назар Петренко' })).toBeVisible()
  await expect(details(page).getByText('No open deals.')).toBeVisible()
  await expectAccessible(page)

  await page.getByRole('button', { name: 'Task', exact: true }).click()
  const task = page.getByRole('dialog')
  await task.getByRole('textbox', { name: 'What to do' }).fill('Надіслати ціну')
  await task.getByRole('button', { name: 'Save' }).click()
  await expect(details(page).getByRole('button', { name: /Надіслати ціну/ })).toBeVisible()

  await details(page).getByRole('button', { name: 'Unlink contact' }).click()
  await expect(details(page).getByRole('heading', { name: 'Unknown sender' })).toBeVisible()
})

test('the keyboard moves through chats, replies and goes back', async ({ page }) => {
  await setUp(page)
  await incoming(page, 'Перший', 'один')
  await incoming(page, 'Другий', 'два')
  await page.goto('/inbox')
  const rows = chats(page).getByRole('link')
  await expect(rows).toHaveCount(2)

  await page.keyboard.press('j')
  await expect(rows.nth(0)).toBeFocused()
  await page.keyboard.press('j')
  await expect(rows.nth(1)).toBeFocused()
  await page.keyboard.press('k')
  await expect(rows.nth(0)).toBeFocused()

  await page.keyboard.press('Enter')
  await expect(composer(page)).toBeFocused()
  await page.keyboard.type('рядок')
  await page.keyboard.press('Shift+Enter')
  await page.keyboard.type('другий')
  await expect(composer(page)).toHaveValue('рядок\nдругий')
  await page.keyboard.press('Enter')
  await expect(composer(page)).toHaveValue('')
  await expect(messages(page).locator('li[data-status="sent"]')).toHaveCount(1)

  await page.keyboard.press('Escape')
  await expect(page).not.toHaveURL(/chat=/)
  await expect(chats(page).locator('a:focus')).toContainText('Другий')
})

test('a long chat opens at the newest message and loads older ones on the way up', async ({ page }) => {
  await setUp(page)
  await incoming(page, 'Назар', 'повідомлення 0')
  const [chat] = await (await page.request.get('/trpc/conversations.list?input=%7B%7D'))
    .json()
    .then((r) => r.result.data.items)
  for (let n = 1; n <= 60; n++)
    await call(page, 'conversations.simulate', { conversationId: chat.id, text: `повідомлення ${n}` })
  await page.goto(`/inbox?chat=${chat.id}`)
  await expect(messages(page).getByText('повідомлення 60', { exact: true })).toBeInViewport()

  await messages(page).evaluate((element) => {
    element.scrollTop = 0
  })
  await expect(messages(page).getByText('повідомлення 0', { exact: true })).toBeAttached()
  // What was on screen stays on screen.
  await expect(messages(page).getByText('повідомлення 11', { exact: true })).toBeInViewport()

  await call(page, 'conversations.simulate', { conversationId: chat.id, text: 'поки читаю' })
  await page.getByRole('button', { name: 'New messages' }).click()
  await expect(messages(page).getByText('поки читаю')).toBeInViewport()
})

test.describe('on a phone', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('the list leads to the chat full screen, and back', async ({ page }) => {
    await setUp(page)
    await incoming(page, 'Назар', 'Добрий день')
    await page.goto('/inbox')
    await expectAccessible(page)

    await chats(page).getByRole('link', { name: /Назар/ }).click()
    await expect(chats(page)).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Back to chats' })).toBeFocused()
    await composer(page).fill('Вітаю')
    await page.getByRole('button', { name: 'Send' }).click()
    await expect(messages(page).locator('li[data-status="sent"]')).toHaveCount(1)
    await expect(composer(page)).toBeInViewport()
    await expectAccessible(page)

    await page.getByRole('button', { name: 'Contact details' }).click()
    await expect(page.getByRole('dialog', { name: 'Contact details' })).toContainText('Unknown sender')
    await page.keyboard.press('Escape')
    await expect(page).toHaveURL(/chat=/)

    await page.getByRole('button', { name: 'Back to chats' }).click()
    await expect(chats(page).getByRole('link', { name: /Назар/ })).toBeFocused()
  })
})
