import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, post } from './helpers.ts'

test.use({ locale: 'uk-UA' })

const password = 'correct-horse'

/** A signed-in page on a new contact, with a note typed and not saved. */
async function typeNote(page: Page) {
  const email = `e2e-${crypto.randomUUID()}@example.com`
  expect((await post(page, '/api/auth/sign-up/email', { name: 'Олена', email, password })).ok()).toBe(true)
  const created = await post(page, '/trpc/contacts.create', { name: 'Ірина Шевчук' })
  const contact = (await created.json()).result.data
  await page.goto(`/contacts?contact=${contact.id}`)
  const note = page.getByRole('textbox', { name: 'Нова нотатка' })
  await note.fill('Передзвонити в понеділок')
  return { email, note }
}

test('an ended session asks to sign in over the page and keeps what was typed', async ({ page }) => {
  const { note } = await typeNote(page)
  await page.context().clearCookies()
  await note.press('Control+Enter')

  const dialog = page.getByRole('dialog', { name: 'Сесія завершилася' })
  await expect(dialog).toBeVisible()
  await expectAccessible(page)
  await page.keyboard.press('Escape')
  await expect(dialog).toBeVisible()

  await dialog.getByLabel('Пароль').fill('wrong-password')
  await dialog.getByRole('button', { name: 'Увійти', exact: true }).click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await dialog.getByLabel('Пароль').fill(password)
  await dialog.getByRole('button', { name: 'Увійти', exact: true }).click()

  await expect(dialog).toBeHidden()
  await expect(note).toHaveValue('Передзвонити в понеділок')
})

test('signing in from another tab is noticed on the way back', async ({ page }) => {
  const { email, note } = await typeNote(page)
  await page.context().clearCookies()
  await note.press('Control+Enter')
  const dialog = page.getByRole('dialog', { name: 'Сесія завершилася' })
  await expect(dialog).toBeVisible()

  expect((await post(page, '/api/auth/sign-in/email', { email, password })).ok()).toBe(true)
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))

  await expect(dialog).toBeHidden()
  await expect(note).toHaveValue('Передзвонити в понеділок')
})
