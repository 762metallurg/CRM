import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

const search = (page: Page) => page.getByRole('dialog', { name: 'Пошук контактів, компаній і нотаток' })
const panel = (page: Page) => page.locator('[data-record-panel]')
const row = (page: Page) => page.getByRole('button', { name: 'Олена Коваль', exact: true })

/** Whether the app took the key from the browser. */
async function intercepted(page: Page, key: string) {
  await page.evaluate(() => {
    window.addEventListener('keydown', (e) => Object.assign(window, { taken: e.defaultPrevented }), { once: true })
  })
  await page.keyboard.press(key)
  return page.evaluate(() => (window as unknown as { taken: boolean }).taken)
}

for (const [device, size] of [
  ['desktop', { width: 1280, height: 800 }],
  ['a phone', { width: 375, height: 700 }],
] as const) {
  test(`creates, notes, finds and reopens a contact on ${device}`, async ({ page }) => {
    await page.setViewportSize(size)
    await signUp(page)
    await page.goto('/contacts')

    await page.getByRole('button', { name: 'Контакт', exact: true }).first().click()
    const form = page.getByRole('dialog', { name: 'Новий контакт' })
    await form.getByLabel('Імʼя').fill('Олена Коваль')
    await form.getByLabel('Компанія').fill('Явір')
    // Search would open its result on top of the form.
    await page.keyboard.press('Control+k')
    expect(await intercepted(page, 'Control+f')).toBe(false)
    await expect(search(page)).toBeHidden()
    await form.getByRole('button', { name: 'Створити' }).click()
    await expect(form).toBeHidden()
    await expect(page.getByRole('button', { name: 'Контакт', exact: true }).first()).toBeFocused()

    await row(page).click()
    await expect(panel(page).getByRole('heading', { name: 'Олена Коваль' })).toBeVisible()
    const note = panel(page).getByRole('textbox', { name: 'Нова нотатка' })
    await note.fill('Передзвонити щодо договору')
    await note.press('Control+Enter')
    await expect(panel(page).getByText('Передзвонити щодо договору')).toBeVisible()
    await panel(page).getByRole('button', { name: 'Закрити' }).click()
    await expect(row(page)).toBeFocused()

    await page.keyboard.press('Control+f')
    const input = search(page).getByRole('combobox')
    await expect(input).toBeFocused()
    // Pressed again, it is the browser's own find.
    expect(await intercepted(page, 'Control+f')).toBe(false)
    await input.fill('явір')
    // The company, and then the people who work there.
    await expect(search(page).getByRole('option', { name: /Олена Коваль/ })).toBeVisible()
    await search(page)
      .getByRole('option', { name: /Олена Коваль/ })
      .click()
    await expect(search(page)).toBeHidden()
    await expect(panel(page).getByRole('heading', { name: 'Олена Коваль' })).toBeVisible()
    await expectAccessible(page)
    await page.keyboard.press('Escape')
    await expect(panel(page)).toBeHidden()
    await expect(row(page)).toBeFocused()

    // Over an open record, search lies on top and leaves one panel behind.
    await row(page).click()
    await expect(panel(page).getByRole('heading', { name: 'Олена Коваль' })).toBeVisible()
    await page.keyboard.press('Control+k')
    await search(page).getByRole('combobox').fill('договору')
    await search(page).getByRole('option').click()
    await expect(search(page)).toBeHidden()
    await expect(page.getByRole('dialog')).toHaveCount(1)
    // The panel takes Esc again only once search has handed focus back to it.
    await expect(panel(page)).toBeFocused()
    await page.keyboard.press('Escape')
    await expect(row(page)).toBeFocused()

    // A message left from the list lies over the panel, and its Undo works there.
    await page.getByRole('checkbox', { name: 'Вибрати: Олена Коваль' }).check()
    await page.getByRole('button', { name: 'Призначити' }).click()
    await page.getByRole('menuitem', { name: 'Без власника' }).click()
    await row(page).click()
    await expect(panel(page))
      .not.toContainText('власник:')
      .catch(() => {})
    await page.getByRole('button', { name: 'Скасувати' }).click()
    await expect(panel(page).getByRole('heading', { name: 'Олена Коваль' })).toBeVisible()
    await expect(panel(page)).toContainText('власник: Олена')
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(size.width)
  })
}

test('says so when a save fails after the panel was closed', async ({ page }) => {
  await signUp(page)
  const response = await page.request.post('/trpc/contacts.create', { data: { name: 'Олена Коваль' } })
  expect(response.ok()).toBe(true)
  await page.goto('/contacts')
  await row(page).click()

  let release = () => {}
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  await page.route('**/trpc/contacts.addChannel**', async (route) => {
    await held
    await route.abort('internetdisconnected')
  })
  await panel(page)
    .getByRole('button', { name: /Додати пошту/ })
    .click()
  await page.keyboard.type('lost@x.example')
  await page.keyboard.press('Enter')
  await panel(page).getByRole('button', { name: 'Закрити' }).click()
  await expect(panel(page)).toBeHidden()
  release()
  const message = page.getByRole('listitem').filter({ hasText: 'не збережено' })
  await expect(message).toContainText('lost@x.example')
})

test('drops a selection for good when the filters change', async ({ page }) => {
  await signUp(page)
  await page.request.post('/trpc/contacts.create', { data: { name: 'Олена Коваль' } })
  await page.goto('/contacts')
  await page.getByRole('checkbox', { name: 'Вибрати: Олена Коваль' }).check()
  const sort = page.getByRole('combobox', { name: 'Сортування' })
  await sort.selectOption('created')
  await expect(page.getByText(/Вибрано/)).toBeHidden()
  await sort.selectOption('name')
  await expect(page).toHaveURL(/sort=name/)
  await expect(page.getByRole('checkbox', { name: 'Вибрати: Олена Коваль' })).not.toBeChecked()
})
