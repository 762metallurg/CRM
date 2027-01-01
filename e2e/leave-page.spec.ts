import { expect, type Page, test } from '@playwright/test'
import { post, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

/** Whether the browser would ask before leaving, as it decides it: by whether anything cancels the event. */
const asks = (page: Page) => page.evaluate(() => !window.dispatchEvent(new Event('beforeunload', { cancelable: true })))

test('leaving is questioned only while a change is on its way', async ({ page }) => {
  await signUp(page)
  const created = await post(page, '/trpc/contacts.create', { name: 'Ірина Шевчук' })
  await page.goto(`/contacts?contact=${(await created.json()).result.data.id}`)
  const note = page.getByRole('textbox', { name: 'Нова нотатка' })
  await note.fill('Передзвонити в понеділок')
  expect(await asks(page)).toBe(false)

  const held = Promise.withResolvers<void>()
  await page.route('**/trpc/contacts.addNote*', async (route) => {
    await held.promise
    await route.continue()
  })
  await note.press('Control+Enter')
  await expect.poll(() => asks(page)).toBe(true)

  held.resolve()
  await expect.poll(() => asks(page)).toBe(false)
})

test('a message that failed to send keeps the question until it is sent', async ({ page }) => {
  await signUp(page)
  await post(page, '/trpc/integrations.enableSimulator', {})
  await post(page, '/trpc/conversations.simulate', { sender: { name: 'Марина' }, text: 'Добрий день' })
  await page.goto('/inbox')
  await page.getByRole('main').getByText('Марина').first().click()

  await page.route('**/trpc/conversations.send*', (route) => route.abort())
  const reply = page.getByRole('textbox', { name: /Відповісти|Повідомлення/ })
  await reply.fill('Вітаю!')
  await reply.press('Enter')
  const retry = page.getByRole('button', { name: /Повторити|ще раз/i })
  await expect(retry).toBeVisible()
  expect(await asks(page)).toBe(true)

  await page.unroute('**/trpc/conversations.send*')
  await retry.click()
  await expect.poll(() => asks(page)).toBe(false)
})

test('a change made offline is questioned until the connection is back', async ({ page, context }) => {
  await signUp(page)
  const created = await post(page, '/trpc/contacts.create', { name: 'Ірина Шевчук' })
  await page.goto(`/contacts?contact=${(await created.json()).result.data.id}`)
  const note = page.getByRole('textbox', { name: 'Нова нотатка' })
  await note.fill('Передзвонити в понеділок')

  await context.setOffline(true)
  await note.press('Control+Enter')
  await expect.poll(() => asks(page)).toBe(true)

  await context.setOffline(false)
  await expect.poll(() => asks(page)).toBe(false)
})
