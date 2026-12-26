import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, post, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

/** Seeds through the API: the forms have their own test. */
async function addContact(page: Page, name: string, data: Record<string, unknown> = {}) {
  const response = await post(page, '/trpc/contacts.create', { name, ...data })
  expect(response.ok()).toBe(true)
}

const rowButtons = (page: Page) => page.locator('tbody [data-row-open]')
const box = (page: Page, name: string) => page.getByRole('checkbox', { name: `Вибрати: ${name}` })

test('adds a contact, warns about a duplicate, searches and filters', async ({ page }) => {
  await signUp(page)
  await page.goto('/contacts')
  await expect(page.getByRole('heading', { name: 'Контактів ще немає' })).toBeVisible()
  await expectAccessible(page)

  await page.getByRole('button', { name: 'Контакт', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Новий контакт' })
  await dialog.getByLabel('Імʼя').fill('Олена Коваль')
  await dialog.getByLabel('Телефон').fill('067 123 45 67')
  await dialog.getByLabel('Компанія').fill('Явір')
  await expectAccessible(page)
  // Mistakes are explained next to their fields, and nothing typed is lost.
  await dialog.getByLabel('Імʼя').fill('  ')
  await dialog.getByLabel('Пошта').fill('olena@@yavir')
  await dialog.getByRole('button', { name: 'Створити' }).click()
  await expect(dialog.getByText('Введіть імʼя.')).toBeVisible()
  await expect(dialog.getByRole('alert')).toContainText('перевірте позначені поля')
  await expectAccessible(page)
  await dialog.getByLabel('Імʼя').fill('Олена Коваль')
  await dialog.getByLabel('Пошта').fill('')
  await dialog.getByRole('button', { name: 'Створити' }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByRole('row', { name: /Олена Коваль/ })).toContainText('Явір')
  await expect(page.getByText('1 з 1 контакту')).toBeVisible()

  await page.getByRole('button', { name: 'Контакт', exact: true }).click()
  await dialog.getByLabel('Імʼя').fill('Олена К.')
  await dialog.getByLabel('Телефон').fill('+38 (067) 123-45-67')
  await expect(dialog.getByText('Такий телефон уже є: Олена Коваль')).toBeVisible()
  await expect(dialog.getByRole('button', { name: 'Все одно створити' })).toBeVisible()
  await expectAccessible(page)
  // Following the link to the existing record keeps the draft for later.
  await dialog.getByRole('button', { name: 'Відкрити: Олена Коваль' }).click()
  await expect(page).toHaveURL(/contact=[0-9a-f-]{36}/)
  // The panel arrives a moment after the URL, and lies over the list once it has.
  const panel = page.getByRole('dialog', { name: 'Олена Коваль' })
  await expect(panel).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
  await page.getByRole('button', { name: 'Контакт', exact: true }).click()
  await expect(dialog.getByLabel('Імʼя')).toHaveValue('Олена К.')
  await dialog.getByRole('button', { name: 'Скасувати' }).click()

  await addContact(page, 'Денис Кравчук')
  await page.goto('/contacts')
  const search = page.getByRole('searchbox', { name: 'Імʼя, телефон або пошта' })
  await search.fill('коваль олена')
  await expect(page).toHaveURL(/q=/)
  await expect(rowButtons(page)).toHaveText(['Олена Коваль'])
  await expect(page.getByText('1 з 1 контакту')).toBeVisible()

  await search.fill('немає такого')
  await expect(page.getByRole('heading', { name: 'Нічого не знайдено' })).toBeVisible()
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Створити «немає такого»' }).click()
  await expect(dialog.getByLabel('Імʼя')).toHaveValue('немає такого')
  await dialog.getByRole('button', { name: 'Скасувати' }).click()
  await page.getByRole('button', { name: 'Скинути фільтри' }).click()
  await expect(search).toHaveValue('')
  await expect(rowButtons(page)).toHaveCount(2)

  await page.getByRole('button', { name: 'Власник', exact: true }).click()
  await page.getByRole('menuitemcheckbox', { name: 'Олена' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('combobox', { name: 'Активність' }).selectOption('30')
  await page.getByRole('combobox', { name: 'Сортування' }).selectOption('created')
  await expect(page).toHaveURL(/owner=.*active=30|active=30.*owner=/)
  await expect(page).toHaveURL(/sort=created/)
  // The URL alone restores the view.
  await page.reload()
  await expect(page.getByRole('combobox', { name: 'Активність' })).toHaveValue('30')
  await expect(rowButtons(page)).toHaveText(['Денис Кравчук', 'Олена Коваль'])
  await page.getByRole('button', { name: 'Прибрати фільтр за активністю' }).click()
  await expect(page).not.toHaveURL(/active=/)
})

test('moves with J and K, selects a range, assigns and deletes with undo', async ({ page }) => {
  await signUp(page)
  for (const name of ['Андрій', 'Богдан', 'Віра', 'Галина']) await addContact(page, name)
  await page.goto('/contacts')
  await expect(rowButtons(page)).toHaveCount(4)

  await page.keyboard.press('j')
  await expect(page.getByRole('button', { name: 'Андрій', exact: true })).toBeFocused()
  await page.keyboard.press('j')
  await page.keyboard.press('j')
  await page.keyboard.press('k')
  await expect(page.getByRole('button', { name: 'Богдан', exact: true })).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(/contact=/)
  await page.goto('/contacts')

  // Typing is not a shortcut.
  const search = page.getByRole('searchbox')
  await search.focus()
  await page.keyboard.press('j')
  await expect(search).toBeFocused()
  await expect(search).toHaveValue('j')
  await search.fill('')
  await expect(rowButtons(page)).toHaveCount(4)

  // One switch turns every single-key shortcut off.
  await page.goto('/settings')
  const toggle = page.getByRole('switch', { name: 'Однолітерні скорочення' })
  await toggle.uncheck()
  await page.getByRole('link', { name: 'Контакти' }).click()
  await expect(rowButtons(page)).toHaveCount(4)
  for (const key of ['j', 'c', '/', '?']) await page.keyboard.press(key)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(rowButtons(page).first()).not.toBeFocused()
  await page.goto('/settings')
  await toggle.check()
  await page.goto('/contacts')
  await expect(rowButtons(page)).toHaveCount(4)

  await box(page, 'Андрій').click()
  await box(page, 'Віра').click({ modifiers: ['Shift'] })
  await expect(page.getByText('Вибрано: 3')).toBeVisible()
  await expectAccessible(page)

  await page.getByRole('button', { name: 'Призначити' }).click()
  await page.getByRole('menuitem', { name: 'Без власника' }).click()
  const andrii = page.getByRole('row', { name: /Андрій/ })
  await expect(andrii).not.toContainText('Олена')
  await page.getByRole('button', { name: 'Скасувати' }).click()
  await expect(andrii).toContainText('Олена')

  await box(page, 'Богдан').click()
  await box(page, 'Віра').click()
  await page.getByRole('button', { name: 'Видалити', exact: true }).click()
  await expect(rowButtons(page)).toHaveText(['Андрій', 'Галина'])
  await expect(page.getByText('Видалено 2 контакти')).toBeVisible()
  await page.getByRole('button', { name: 'Скасувати' }).last().click()
  await expect(rowButtons(page)).toHaveCount(4)

  await page.getByRole('checkbox', { name: 'Вибрати всі завантажені контакти' }).check()
  await expect(page.getByText('Вибрано: 4')).toBeVisible()
  await page.getByRole('button', { name: 'Зняти вибір' }).click()
  await expect(page.getByText(/Вибрано/)).toBeHidden()
})

test('loads more as the list scrolls and renders only what is near the screen', async ({ page }) => {
  await signUp(page)
  await Promise.all(Array.from({ length: 130 }, (_, i) => addContact(page, `Контакт ${String(i).padStart(3, '0')}`)))
  await page.goto('/contacts')
  await expect(page.getByText('50 з 130 контактів')).toBeVisible()
  expect(await rowButtons(page).count()).toBeLessThan(50)

  // Focus survives the list scrolling and redrawing under it.
  for (let i = 0; i < 30; i++) await page.keyboard.press('j')
  await expect(page.getByRole('button', { name: 'Контакт 029' })).toBeFocused()
  await expect(page.getByRole('button', { name: 'Контакт 029' })).toBeInViewport()

  await expect(async () => {
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
    await expect(page.getByRole('button', { name: 'Контакт 129' })).toBeVisible({ timeout: 500 })
  }).toPass()
  await expect(page.getByText('130 з 130 контактів')).toBeVisible()
  expect(await rowButtons(page).count()).toBeLessThan(60)
})

test('adds, searches, opens and deletes a company', async ({ page }) => {
  await signUp(page)
  await page.goto('/companies')
  await expect(page.getByRole('heading', { name: 'Компаній ще немає' })).toBeVisible()
  await expectAccessible(page)

  await page.getByRole('button', { name: 'Компанія', exact: true }).first().click()
  const dialog = page.getByRole('dialog', { name: 'Нова компанія' })
  await dialog.getByLabel('Назва компанії').fill('Явір')
  await dialog.getByLabel('Домен').fill('yavir.ua')
  await dialog.getByRole('button', { name: 'Створити' }).click()
  await expect(dialog).toBeHidden()
  await addContact(page, 'Олена', { companyName: 'Явір' })
  await addContact(page, 'Ірина', { companyName: 'Студія «Ірис»' })
  await page.reload()

  const row = page.getByRole('row', { name: /Явір/ })
  await expect(row.getByRole('cell').nth(2)).toHaveText('1')
  await expectAccessible(page)

  await page.getByRole('searchbox', { name: 'Назва, домен або телефон' }).fill('yavir')
  await expect(rowButtons(page)).toHaveText(['Явір'])
  await page.getByRole('button', { name: 'Явір', exact: true }).click()
  await expect(page).toHaveURL(/company=[0-9a-f-]{36}/)
  // The panel arrives a moment after the URL, and lies over the list once it has.
  const panel = page.getByRole('dialog', { name: 'Явір' })
  await expect(panel).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()

  await page.getByRole('button', { name: 'Видалити: Явір' }).click()
  await expect(page.getByRole('heading', { name: 'Нічого не знайдено' })).toBeVisible()
  await page.getByRole('button', { name: 'Скасувати' }).click()
  await expect(rowButtons(page)).toHaveText(['Явір'])
})

test('lists fit a phone, in the dark theme too', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 700 })
  await signUp(page)
  await addContact(page, 'Олена Коваль-Вишневецька', {
    companyName: 'Товариство з дуже довгою назвою «Явір»',
    channels: [{ kind: 'phone', value: '+380671234567' }],
  })

  for (const theme of ['light', 'dark']) {
    for (const path of ['/contacts', '/companies']) {
      await page.goto(path)
      await page.evaluate((value) => localStorage.setItem('theme', value), theme)
      await page.reload()
      await expect(rowButtons(page)).toHaveCount(1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
      await expectAccessible(page)
    }
  }

  // The form takes the whole screen.
  await page.getByRole('button', { name: 'Компанія' }).click()
  const size = await page.getByRole('dialog').boundingBox()
  expect(size).toMatchObject({ x: 0, y: 0, width: 375, height: 700 })
  await expectAccessible(page)
})
