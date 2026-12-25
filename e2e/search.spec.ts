import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, post, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

/** Records made through the API of the signed-in page. */
async function create(page: Page, procedure: string, data: object) {
  const response = await post(page, `/trpc/${procedure}`, data)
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

const dialog = (page: Page) => page.getByRole('dialog', { name: 'Пошук і команди' })

test('finds a record from the keyboard and opens it', async ({ page }) => {
  const { company, petro } = await seed(page)

  await page.keyboard.press('Control+k')
  const input = dialog(page).getByRole('combobox')
  await expect(input).toBeFocused()
  // Before anything is typed, the menu offers actions.
  await expect(dialog(page).getByRole('option', { name: 'Нова угода' })).toHaveAttribute('aria-selected', 'true')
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
  // The search can be batched with the queries of the screen under it, which puts its name in the middle.
  await page.route(/\/trpc\/[^?]*search\.global/, async (route) => {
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
  await expect(dialog(page).getByRole('group', { name: 'Дії' })).toBeVisible()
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

test('offers actions and sections, and creates what the page is about', async ({ page }) => {
  await seed(page)
  const input = dialog(page).getByRole('combobox')

  await page.keyboard.press('/')
  await expect(input).toBeFocused()
  await input.fill('налашт')
  await expect(dialog(page).getByRole('option')).toHaveText(['Налаштування'])
  await input.press('Enter')
  await expect(page).toHaveURL('/settings')

  await page.keyboard.press('Control+k')
  await input.fill('компанії')
  await input.press('Enter')
  await expect(page).toHaveURL('/companies')
  await expect(page.locator('#content')).toBeFocused()

  // C offers only new records, the page's own first.
  await page.keyboard.press('c')
  const create = page.getByRole('dialog', { name: 'Створити' })
  await expect(create.getByRole('option')).toHaveText(['Нова компанія', 'Нова угода', 'Новий контакт', 'Нове завдання'])
  await expectAccessible(page)
  await create.getByRole('combobox').fill('щось')
  await expect(create.getByText('Нічого не знайдено')).toBeVisible()
  await create.getByRole('combobox').fill('')
  await page.keyboard.press('Enter')
  const form = page.getByRole('dialog', { name: 'Нова компанія' })
  await expect(form.getByLabel('Назва')).toBeFocused()
  // Not a shortcut while typing, nor over a form.
  await page.keyboard.type('c/?')
  await expect(form.getByLabel('Назва')).toHaveValue('c/?')
  await page.keyboard.press('Escape')
  await expect(form).toBeHidden()

  await page.keyboard.press('?')
  const help = page.getByRole('dialog', { name: 'Клавіатурні скорочення' })
  await expect(help.getByRole('switch', { name: 'Однолітерні скорочення' })).toBeChecked()
  await expectAccessible(page)
  await page.keyboard.press('Escape')
  await expect(help).toBeHidden()
})

test('finds a deal and opens it', async ({ page }) => {
  await seed(page)
  await create(page, 'pipelines.ensure', { name: 'Воронка', stages: [{ name: 'Нові', probability: 10 }] })
  const list = await (await page.request.get('/trpc/pipelines.list')).json()
  const stageId = list.result.data[0].stages[0].id
  const deal = await create(page, 'deals.create', { title: 'Редизайн сайту', stageId })

  await page.keyboard.press('Control+k')
  await dialog(page).getByRole('combobox').fill('редизайн')
  await expect(dialog(page).getByRole('group', { name: 'Угоди' }).getByRole('option')).toContainText('Нові')
  await dialog(page).getByRole('combobox').press('Enter')
  await expect(page).toHaveURL(`/?deal=${deal.id}`)
})
