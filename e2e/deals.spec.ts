import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, post, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

const column = (page: Page, stage: string) => page.getByRole('region', { name: stage, exact: true })
const title = (page: Page, name: string) => page.getByRole('button', { name, exact: true })

/** Seeds through the API: the form has its own steps below. */
async function addDeal(page: Page, data: Record<string, unknown>) {
  await post(page, '/trpc/pipelines.ensure', {
    name: 'Основна воронка',
    stages: ['Нові', 'Кваліфіковані', 'Пропозиція', 'Перемовини'].map((name) => ({ name, probability: 10 })),
  })
  const list = await (await page.request.get('/trpc/pipelines.list')).json()
  const response = await post(page, '/trpc/deals.create', { stageId: list.result.data[0].stages[0].id, ...data })
  expect(response.ok()).toBe(true)
}

test('creates a deal, edits it in the panel and finds it in the table', async ({ page }) => {
  await signUp(page)
  await post(page, '/trpc/contacts.create', { name: 'Олена Коваль', companyName: 'ТОВ «Явір»' })
  await page.goto('/deals')
  // The first visit makes the pipeline, with stage names in the user's language.
  await expect(column(page, 'Нові')).toBeVisible()
  await expect(column(page, 'Перемовини')).toBeVisible()
  await expectAccessible(page)

  await page.getByRole('button', { name: 'Угода', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Нова угода' })
  await dialog.getByRole('button', { name: 'Створити' }).click()
  await expect(dialog.getByText('Введіть назву угоди.')).toBeVisible()
  await dialog.getByLabel('Назва').fill('Редизайн сайту')
  await dialog.getByLabel('Сума').fill('48 000')
  await dialog.getByLabel('Контакт').fill('Олена')
  // The answer for the whole name, not for its first letters.
  await expect(
    dialog.locator('ul[aria-busy="false"]').getByRole('button', { name: 'Вибрати Олена Коваль' }),
  ).toBeVisible()
  await dialog.getByLabel('Контакт').press('Enter')
  await expect(dialog.getByRole('button', { name: 'Прибрати Олена Коваль' })).toBeVisible()
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Створити' }).click()
  await expect(dialog).toBeHidden()

  const fresh = column(page, 'Нові')
  // The company came with the contact.
  await expect(fresh).toContainText('ТОВ «Явір»')
  await expect(fresh).toContainText('48 000 ₴')
  await expect(fresh).toContainText('Немає наступного кроку')

  await title(page, 'Редизайн сайту').click()
  const panel = page.getByRole('dialog', { name: 'Редизайн сайту' })
  await expect(page).toHaveURL(/deal=[0-9a-f-]{36}/)
  await expect(panel.getByText('Угоду створено')).toBeVisible()
  await expectAccessible(page)
  await panel.getByRole('button', { name: 'Змінити поле «Сума»:' }).click()
  await panel.getByRole('textbox', { name: 'Сума' }).fill('52000,50')
  await panel.getByRole('textbox', { name: 'Сума' }).press('Enter')
  await expect(panel).toContainText('52 000,50 ₴')
  const closing = panel.getByLabel('Очікуване закриття')
  await closing.fill('2027-01-15')
  await closing.press('Enter')
  // Saving leaves the focus where it was.
  await expect(closing).toBeFocused()
  await panel.getByRole('combobox', { name: 'Етап' }).selectOption({ label: 'Пропозиція' })
  await expect(panel.getByText('Етап: Нові → Пропозиція')).toBeVisible()
  await panel.getByRole('button', { name: 'Прибрати Олена Коваль' }).click()
  await expect(panel.getByText('Контакти ще не додано.')).toBeVisible()
  await panel.getByRole('listitem').filter({ hasText: 'прибрано з угоди' }).getByRole('button').click()
  await expect(panel.getByRole('button', { name: 'Відкрити контакт Олена Коваль' })).toBeVisible()

  // Losing asks why, and the reason stays on the deal.
  await panel.getByRole('button', { name: 'Програно' }).click()
  const lost = page.getByRole('dialog', { name: 'Угоду програно' })
  await lost.getByLabel('Причина (необовʼязково)').fill('Дорого')
  await lost.getByRole('button', { name: 'Позначити програною' }).click()
  await expect(panel.getByRole('button', { name: 'Відкрити знову' })).toBeVisible()
  await expect(panel.getByText('Дорого').first()).toBeVisible()
  await panel.getByRole('button', { name: 'Відкрити знову' }).click()
  await expect(panel.getByRole('combobox', { name: 'Етап' })).toBeVisible()
  await expect(panel.getByText('Угоду відкрито знову', { exact: true })).toBeVisible()

  // Delete, with Undo bringing it back.
  await panel.getByRole('button', { name: 'Видалити угоду' }).click()
  await expect(panel).toBeHidden()
  await expect(column(page, 'Пропозиція')).not.toContainText('Редизайн сайту')
  await page.getByRole('listitem').filter({ hasText: 'Угоду видалено.' }).getByRole('button').click()
  await expect(panel).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()

  await page.getByRole('button', { name: 'Таблиця' }).click()
  await expect(page).toHaveURL(/view=table/)
  await expect(page.getByRole('row', { name: /Редизайн сайту/ })).toContainText('Пропозиція')
  await expect(page.getByText('Разом: 52 000,50 ₴')).toBeVisible()
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Виграні' }).click()
  await expect(page.getByRole('heading', { name: 'Нічого не знайдено' })).toBeVisible()
  // The URL alone restores the view.
  await page.reload()
  await expect(page.getByRole('button', { name: 'Виграні' })).toHaveAttribute('aria-pressed', 'true')
  await page.getByRole('button', { name: 'Скинути фільтри' }).click()
  await expect(title(page, 'Редизайн сайту')).toBeVisible()
  await page.keyboard.press('j')
  await expect(title(page, 'Редизайн сайту')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(panel).toBeVisible()
})

test('moves and closes deals by keyboard, menu and mouse, with Undo', async ({ page }) => {
  await signUp(page)
  await addDeal(page, { title: 'Лендинг', amount: 1_800_000 })
  await addDeal(page, { title: 'Каталог', amount: 50_000, currency: 'USD' })
  await page.goto('/deals')
  const fresh = column(page, 'Нові')
  const qualified = column(page, 'Кваліфіковані')
  // Currencies are never added together.
  await expect(fresh).toContainText('18 000 ₴ · 500 $')

  await title(page, 'Лендинг').focus()
  await page.keyboard.press('Shift+ArrowRight')
  await expect(qualified).toContainText('Лендинг')
  await expect(title(page, 'Лендинг')).toBeFocused()
  await page.getByRole('button', { name: 'Повернути' }).click()
  await expect(fresh).toContainText('Лендинг')

  await title(page, 'Лендинг').focus()
  await page.keyboard.press('m')
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('3')
  await expect(column(page, 'Пропозиція')).toContainText('Лендинг')
  await expect(title(page, 'Лендинг')).toBeFocused()

  await page.getByRole('button', { name: 'Перемістити «Лендинг»' }).click()
  await page.getByRole('menuitem', { name: 'Виграно' }).click()
  await expect(title(page, 'Лендинг')).toHaveCount(0)
  await page.getByRole('listitem').filter({ hasText: 'угоду виграно' }).getByRole('button').click()
  await expect(column(page, 'Пропозиція')).toContainText('Лендинг')

  const from = await title(page, 'Каталог').boundingBox()
  const to = await qualified.boundingBox()
  if (!from || !to) throw new Error('not on screen')
  await page.mouse.move(from.x + 5, from.y + 5)
  await page.mouse.down()
  await page.mouse.move(to.x + 40, to.y + 40, { steps: 10 })
  // The column lights up once it is the drop target; a busy machine gets there after the pointer does.
  await expect(qualified).toHaveClass(/bg-accent-soft/)
  // Told apart by the card: saves of the moves above may still be on their way.
  const id = await page.locator('[data-card]').filter({ hasText: 'Каталог' }).getAttribute('data-card')
  const dropped = page.waitForResponse(
    (response) =>
      response.url().includes('deals.move') && response.ok() && !!response.request().postData()?.includes(`${id}`),
  )
  await page.mouse.up()
  await expect(qualified).toContainText('Каталог')
  // Dropping is not a click: no panel opens.
  await expect(page).not.toHaveURL(/deal=/)
  // The card moves at once, while the save waits its turn behind the Undo: a reload before it would drop it.
  await dropped
  await page.reload()
  await expect(qualified).toContainText('Каталог')
})

test('shows one stage at a time on a phone, and deals inside a company', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signUp(page)
  await addDeal(page, { title: 'Лендинг для курсу', amount: 1_800_000, companyName: 'Освіта+' })
  await page.goto('/deals')
  await expect(page.getByRole('button', { name: 'Нові 1' })).toHaveAttribute('aria-pressed', 'true')
  await expect(title(page, 'Лендинг для курсу')).toBeVisible()
  await expectAccessible(page)
  await page.getByRole('button', { name: /^Перемістити в…/ }).click()
  await page.getByRole('menuitem', { name: 'Кваліфіковані' }).click()
  await expect(title(page, 'Лендинг для курсу')).toBeHidden()
  await page.getByRole('button', { name: 'Кваліфіковані 1' }).click()
  await expect(title(page, 'Лендинг для курсу')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)

  await title(page, 'Лендинг для курсу').click()
  const panel = page.getByRole('dialog', { name: 'Лендинг для курсу' })
  await expect(panel.getByRole('button', { name: 'Виграно' })).toBeVisible()
  await expectAccessible(page)
  await panel.getByRole('button', { name: 'Поля' }).click()
  await panel.getByRole('button', { name: 'Відкрити компанію Освіта+' }).click()
  const company = page.getByRole('dialog', { name: 'Освіта+' })
  await expect(company.getByRole('button', { name: 'Лендинг для курсу' })).toBeVisible()
  await company.getByRole('button', { name: 'Додати угоду' }).click()
  const dialog = page.getByRole('dialog', { name: 'Нова угода' })
  await expect(dialog.getByLabel('Компанія')).toHaveValue('Освіта+')
  await dialog.getByLabel('Назва').fill('Друга угода')
  await dialog.getByRole('button', { name: 'Створити' }).click()
  await expect(company.getByRole('button', { name: 'Друга угода' })).toBeVisible()
  await expectAccessible(page)
})

test('takes a new deal and its contact from what is on screen, and refuses a slipped year', async ({ page }) => {
  await signUp(page)
  await addDeal(page, { title: 'Лендинг' })
  await post(page, '/trpc/contacts.create', { name: 'Олена Коваль', companyName: 'Явір' })
  await post(page, '/trpc/contacts.create', { name: 'Петро Бондар' })
  const second = await post(page, '/trpc/pipelines.create', {
    name: 'Партнери',
    stages: [{ name: 'Знайомство', probability: 10 }],
  })
  const { id } = (await second.json()).result.data
  await page.goto(`/deals?pipeline=${id}`)
  await expect(column(page, 'Знайомство')).toBeVisible()

  // C on a chosen pipeline starts the deal there.
  await page.keyboard.press('c')
  await expect(page.getByRole('dialog', { name: 'Створити' })).toBeVisible()
  await page.keyboard.press('Enter')
  const dialog = page.getByRole('dialog', { name: 'Нова угода' })
  await expect(dialog.getByLabel('Етап').locator('option:checked')).toHaveText('Знайомство')

  // Enter before the answer arrives must not take a match for the earlier text.
  const contact = dialog.getByLabel('Контакт')
  await contact.fill('Олена')
  // The answer for the whole name, not for its first letters.
  await expect(
    dialog.locator('ul[aria-busy="false"]').getByRole('button', { name: 'Вибрати Олена Коваль' }),
  ).toBeVisible()
  let answer = () => {}
  const held = new Promise<void>((resolve) => {
    answer = resolve
  })
  await page.route('**/trpc/contacts.list**', async (route) => {
    await held
    await route.continue()
  })
  await contact.fill('Петро')
  await contact.press('Enter')
  await expect(dialog.getByRole('button', { name: /^Прибрати/ })).toHaveCount(0)
  answer()
  await expect(dialog.getByRole('button', { name: 'Вибрати Петро Бондар' })).toBeVisible()
  await contact.press('Enter')
  await expect(dialog.getByRole('button', { name: 'Прибрати Петро Бондар' })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()

  await page.goto('/tasks')
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible()
  await page.keyboard.press('c')
  await expect(page.getByRole('dialog', { name: 'Створити' })).toBeVisible()
  await page.keyboard.press('Enter')
  const task = page.getByRole('dialog', { name: 'Нове завдання' })
  await task.getByLabel('Що зробити').fill('Подзвонити')
  await task.getByLabel('Дата').fill('0026-05-01')
  await task.getByLabel('Час').fill('10:00')
  await task.getByLabel('Час').press('Enter')
  await expect(task.getByRole('alert')).toHaveText('Вкажіть дату з 2000 по 2100 рік.')
})
