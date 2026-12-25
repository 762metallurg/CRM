import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

/** Records made through the API of the signed-in page. */
async function create(page: Page, procedure: string, data: object) {
  const response = await page.request.post(`/trpc/${procedure}`, { data })
  expect(response.ok()).toBe(true)
  return (await response.json()).result.data as { id: string }
}

/** The shortcut works once the app has rendered. */
async function goHome(page: Page) {
  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Пошук', exact: true })).toBeVisible()
}

async function seed(page: Page) {
  await signUp(page)
  const company = await create(page, 'companies.create', { name: 'ТОВ «Явір»', domain: 'yavir.ua' })
  const olena = await create(page, 'contacts.create', { name: 'Олена Коваль', companyId: company.id })
  const petro = await create(page, 'contacts.create', { name: 'Петро Коваленко' })
  await create(page, 'contacts.addNote', { record: { contactId: petro.id }, body: 'Коваль просив передзвонити' })
  await goHome(page)
  return { company, olena, petro }
}

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Пошук контактів, компаній і нотаток' })

test('finds a record from the keyboard and opens it', async ({ page }) => {
  const { company, petro } = await seed(page)

  await page.keyboard.press('Control+k')
  const input = dialog(page).getByRole('combobox')
  await expect(input).toBeFocused()
  await expectAccessible(page)

  await input.fill('коваль')
  const options = dialog(page).getByRole('option')
  await expect(options).toHaveCount(3)
  await expect(dialog(page).getByRole('group', { name: 'Контакти' }).getByRole('option')).toHaveCount(2)
  await expect(dialog(page).getByRole('group', { name: 'Нотатки' })).toContainText('просив передзвонити')
  await expect(options.first()).toContainText('Олена Коваль')
  await expect(options.first()).toHaveAttribute('aria-selected', 'true')
  await expectAccessible(page)

  await input.press('ArrowDown')
  await expect(options.nth(1)).toHaveAttribute('aria-selected', 'true')
  await expect(input).toHaveAttribute('aria-activedescendant', (await options.nth(1).getAttribute('id')) ?? '')
  await input.press('ArrowUp')
  await input.press('ArrowUp')
  await expect(options.nth(2)).toHaveAttribute('aria-selected', 'true')
  await input.press('Enter')
  await expect(dialog(page)).toBeHidden()
  await expect(page).toHaveURL(`/?contact=${petro.id}`)

  // Enter right after typing waits for the answer to what was typed.
  await goHome(page)
  await page.keyboard.press('Control+k')
  await dialog(page).getByRole('combobox').fill('явір')
  await dialog(page).getByRole('combobox').press('Enter')
  await expect(page).toHaveURL(`/?company=${company.id}`)
})

test('shows and opens only answers to what is typed now, however late others arrive', async ({ page }) => {
  const { company } = await seed(page)
  // Holds the answers to the terms named here until they are let go.
  const held = new Map<string, () => void>()
  const holding = new Set(['коваль', 'явір'])
  await page.route('**/trpc/search.global**', async (route) => {
    const term = [...holding].find((word) => decodeURIComponent(route.request().url()).includes(`"${word}"`))
    if (term) await new Promise<void>((release) => held.set(term, release))
    await route.continue()
  })
  await page.keyboard.press('Control+k')
  const input = dialog(page).getByRole('combobox')

  await input.fill('коваль')
  await expect(dialog(page).getByRole('status')).toHaveText('Шукаємо…')
  await input.fill('петро')
  await expect(dialog(page).getByRole('option')).toHaveText([/Петро Коваленко/])
  const late = page.waitForResponse((response) => decodeURIComponent(response.url()).includes('"коваль"'))
  held.get('коваль')?.()
  await late
  await expect(dialog(page).getByRole('option')).toHaveText([/Петро Коваленко/])

  // Enter while the list still answers the earlier term waits for the right one.
  await input.fill('явір')
  await expect.poll(() => held.has('явір')).toBe(true)
  await input.press('Enter')
  await expect(dialog(page)).toBeVisible()
  held.get('явір')?.()
  await expect(page).toHaveURL(`/?company=${company.id}`)
})

test('opens from the button, explains an empty result and closes with Esc', async ({ page }) => {
  await seed(page)
  const button = page.getByRole('button', { name: 'Пошук', exact: true })

  await button.click()
  await expect(dialog(page)).toContainText('Введіть щонайменше два символи.')
  await dialog(page).getByRole('combobox').fill('щось зовсім інше')
  await expect(dialog(page).getByRole('status')).toContainText('Нічого не знайдено')
  await expectAccessible(page)

  await page.keyboard.press('Escape')
  await expect(dialog(page)).toBeHidden()
  await expect(button).toBeFocused()

  await button.click()
  await expect(dialog(page).getByRole('combobox')).toHaveValue('')
})

test('works on a phone, in the dark theme', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 600 })
  await page.emulateMedia({ colorScheme: 'dark' })
  const { company } = await seed(page)

  await page.getByRole('button', { name: 'Пошук', exact: true }).click()
  await dialog(page).getByRole('combobox').fill('yavir')
  const found = dialog(page).getByRole('option', { name: /^ТОВ «Явір»/ })
  await expect(found).toBeVisible()
  await expectAccessible(page)
  await found.click()
  await expect(page).toHaveURL(`/?company=${company.id}`)
})
