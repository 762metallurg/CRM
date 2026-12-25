import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

async function call<T = { id: string }>(page: Page, procedure: string, data: unknown): Promise<T> {
  const response = await page.request.post(`/trpc/${procedure}`, { data })
  expect(response.ok(), await response.text()).toBe(true)
  return (await response.json()).result.data
}

const panel = (page: Page) => page.getByRole('dialog')
const value = (page: Page, field: string, text: string) =>
  panel(page).getByRole('button', { name: `Змінити поле «${field}»: ${text}`, exact: true })

async function openContact(page: Page) {
  await signUp(page)
  const contact = await call(page, 'contacts.create', {
    name: 'Олена Коваль',
    companyName: 'ТОВ «Явір»',
    channels: [{ kind: 'phone', value: '+380 67 123 45 67' }],
  })
  await page.goto(`/contacts?contact=${contact.id}`)
  await expect(panel(page).getByRole('heading', { name: 'Олена Коваль' })).toBeVisible()
  return contact
}

test('edits fields inline, by keyboard, without losing typed text', async ({ page }) => {
  await openContact(page)
  await expect(panel(page).getByText('ТОВ «Явір» · власник: Олена')).toBeVisible()
  await expectAccessible(page)

  // Esc cancels the edit and leaves the panel open; focus returns to the value.
  await value(page, 'Імʼя', 'Олена Коваль').focus()
  await page.keyboard.press('Enter')
  await page.keyboard.type('Інше')
  await page.keyboard.press('Escape')
  await expect(value(page, 'Імʼя', 'Олена Коваль')).toBeFocused()

  await page.keyboard.press('Enter')
  await page.keyboard.type('Олена Бондар')
  await page.keyboard.press('Enter')
  await expect(panel(page).getByRole('heading', { name: 'Олена Бондар' })).toBeVisible()

  // A refused save brings the editor back with the text still in it.
  await page.route('**/trpc/contacts.update**', (route) => route.abort('internetdisconnected'))
  await value(page, 'Імʼя', 'Олена Бондар').click()
  await page.keyboard.type('Не загубити')
  await page.keyboard.press('Enter')
  await expect(panel(page).getByRole('alert')).toContainText('Не збережено')
  await expect(panel(page).getByRole('textbox', { name: 'Імʼя' })).toHaveValue('Не загубити')
  await expect(panel(page).getByRole('heading', { name: 'Олена Бондар' })).toBeVisible()
  await expectAccessible(page)
  await page.unroute('**/trpc/contacts.update**')
  await panel(page).getByRole('textbox', { name: 'Імʼя' }).press('Escape')

  // Several phones, removal and Undo.
  await panel(page)
    .getByRole('button', { name: /Додати: Додати телефон|Додати телефон/ })
    .click()
  await page.keyboard.type('050 000 00 00')
  await page.keyboard.press('Enter')
  await expect(value(page, 'Телефон', '050 000 00 00')).toBeVisible()
  await panel(page).getByRole('button', { name: 'Прибрати 050 000 00 00' }).click()
  await expect(value(page, 'Телефон', '050 000 00 00')).toBeHidden()
  await panel(page).getByRole('button', { name: 'Повернути' }).click()
  await expect(value(page, 'Телефон', '050 000 00 00')).toBeVisible()

  // A typed company is created, and leaving the field saves it.
  await value(page, 'Компанія', 'ТОВ «Явір»').click()
  await page.keyboard.type('Нова фірма')
  await page.keyboard.press('Tab')
  await expect(panel(page).getByRole('button', { name: 'Відкрити компанію Нова фірма' })).toBeVisible()

  await panel(page).getByLabel('Власник').selectOption({ label: 'Не призначено' })
  await expect(panel(page).getByText('власник:')).toBeHidden()

  await page.reload()
  await expect(panel(page).getByRole('heading', { name: 'Олена Бондар' })).toBeVisible()
  await expect(value(page, 'Телефон', '050 000 00 00')).toBeVisible()
  await expect(panel(page).getByRole('button', { name: 'Відкрити компанію Нова фірма' })).toBeVisible()

  await page.keyboard.press('Escape')
  await expect(panel(page)).toBeHidden()
  await expect(page).toHaveURL('/contacts')
})

test('writes, edits, deletes and restores notes on the thread', async ({ page }) => {
  await openContact(page)
  const note = panel(page).getByRole('textbox', { name: 'Нова нотатка' })
  await note.fill('Бюджет погоджує директор')
  await note.press('Control+Enter')
  const entry = panel(page).getByRole('listitem').filter({ hasText: 'Бюджет погоджує директор' })
  await expect(entry.getByRole('button', { name: 'Редагувати нотатку' })).toBeVisible()
  await expect(note).toHaveValue('')
  await expectAccessible(page)

  await entry.getByRole('button', { name: 'Редагувати нотатку' }).click()
  const editor = panel(page).getByRole('textbox', { name: 'Редагувати нотатку' })
  await editor.fill('Рішення до кінця місяця')
  await editor.press('Control+Enter')
  await expect(panel(page).getByText('Рішення до кінця місяця')).toBeVisible()

  await panel(page).getByRole('button', { name: 'Видалити нотатку' }).click()
  await expect(panel(page).getByText('Рішення до кінця місяця')).toBeHidden()
  // Undo is inside the dialog's focus trap, so it works from the keyboard too.
  await panel(page).getByRole('button', { name: 'Повернути' }).focus()
  await page.keyboard.press('Enter')
  await expect(panel(page).getByText('Рішення до кінця місяця')).toBeVisible()

  // Unsaved text survives closing the panel, and a failed save keeps it.
  await note.fill('Чернетка')
  await panel(page).getByRole('button', { name: 'Закрити' }).click()
  await expect(panel(page)).toBeHidden()
  await page.goBack()
  await expect(note).toHaveValue('Чернетка')
  await page.route('**/trpc/contacts.addNote**', (route) => route.abort('internetdisconnected'))
  await panel(page).getByRole('button', { name: 'Зберегти' }).click()
  await expect(panel(page).getByRole('alert')).toContainText('Нотатку не збережено')
  await expect(note).toHaveValue('Чернетка')
})

test('loads earlier entries, links records and restores a deleted one', async ({ page }) => {
  const contact = await openContact(page)
  for (let i = 1; i <= 21; i++)
    await call(page, 'contacts.addNote', { record: { contactId: contact.id }, body: `Запис ${i}` })
  await page.reload()
  await expect(panel(page).getByText('Запис 21', { exact: true })).toBeVisible()
  await expect(panel(page).getByText('Контакт створено')).toBeHidden()
  await panel(page).getByRole('button', { name: 'Показати раніші' }).click()
  await expect(panel(page).getByText('Контакт створено')).toBeVisible()

  await panel(page).getByRole('button', { name: 'Відкрити компанію ТОВ «Явір»' }).click()
  await expect(panel(page).getByRole('heading', { name: 'ТОВ «Явір»', level: 2 })).toBeVisible()
  await expect(page).toHaveURL(/company=/)
  await expectAccessible(page)
  await panel(page).getByRole('button', { name: 'Олена Коваль' }).click()
  await expect(panel(page).getByRole('heading', { name: 'Олена Коваль' })).toBeVisible()

  await panel(page).getByRole('button', { name: 'Видалити контакт' }).click()
  await expect(panel(page)).toBeHidden()
  await page.getByRole('button', { name: 'Повернути' }).click()
  await expect(panel(page).getByRole('heading', { name: 'Олена Коваль' })).toBeVisible()
})

test('fills a phone screen, in dark theme too, and explains a missing record', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 })
  await page.emulateMedia({ colorScheme: 'dark' })
  await openContact(page)
  expect((await panel(page).boundingBox())?.width).toBe(375)
  await expectAccessible(page)
  // History first; the fields are one tap away.
  await expect(panel(page).getByRole('textbox', { name: 'Нова нотатка' })).toBeVisible()
  await expect(value(page, 'Імʼя', 'Олена Коваль')).toBeHidden()
  await panel(page).getByRole('button', { name: 'Поля' }).click()
  await expect(value(page, 'Імʼя', 'Олена Коваль')).toBeVisible()
  await expectAccessible(page)

  await page.goto('/contacts?contact=00000000-0000-7000-8000-000000000000')
  await expect(panel(page).getByRole('heading', { name: 'Запис не знайдено' })).toBeVisible()
  await expectAccessible(page)
})
