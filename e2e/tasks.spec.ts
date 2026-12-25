import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, post, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

async function call<T = { id: string }>(page: Page, procedure: string, data: unknown): Promise<T> {
  const response = await post(page, `/trpc/${procedure}`, data)
  expect(response.ok(), await response.text()).toBe(true)
  return (await response.json()).result.data
}

/** A day counted from today, on the workspace's clock. */
const day = (offset = 0) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' }).format(Date.now() + offset * 86_400_000)

const group = (page: Page, name: string) => page.getByRole('region', { name: new RegExp(`^${name}`) })
const cell = (page: Page, date: string) => page.locator(`[data-date="${date}"]`)
const item = (page: Page, date: string, title: string) =>
  cell(page, date)
    .getByRole('button', { name: new RegExp(`${title}(, .*)?$`) })
    .first()

test('creates a task, completes it with undo, edits and deletes it from the keyboard', async ({ page }) => {
  await signUp(page)
  await page.goto('/tasks')
  await expect(page.getByRole('heading', { name: 'Тут немає завдань' })).toBeVisible()
  await expectAccessible(page)

  await page.getByRole('button', { name: 'Завдання', exact: true }).first().click()
  const dialog = page.getByRole('dialog')
  await dialog.getByRole('button', { name: 'Зберегти' }).click()
  await expect(dialog.getByRole('alert')).toHaveText('Напишіть, що потрібно зробити.')
  await dialog.getByLabel('Що зробити').fill('Передзвонити Олені')
  await dialog.getByLabel('Дата').fill(day(1))
  await dialog.getByLabel('Час (необовʼязково)').fill('14:30')
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Зберегти' }).click()
  await expect(group(page, 'Пізніше').getByRole('button', { name: 'Передзвонити Олені', exact: true })).toBeVisible()
  await expect(group(page, 'Пізніше')).toContainText('14:30')

  await call(page, 'tasks.create', { title: 'Надіслати рахунок', due: { on: day(-2) } })
  await call(page, 'tasks.create', { title: 'Колись потім' })
  await page.reload()
  await expect(group(page, 'Прострочені')).toContainText('2 дні')
  await expect(group(page, 'Без дати')).toContainText('Колись потім')

  // J moves down the list, Enter opens, Esc closes and the focus comes back.
  await page.keyboard.press('j')
  const first = page.getByRole('button', { name: 'Надіслати рахунок', exact: true })
  await expect(first).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(dialog.getByLabel('Що зробити')).toHaveValue('Надіслати рахунок')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(first).toBeFocused()

  await page.getByRole('checkbox', { name: 'Виконано: Надіслати рахунок' }).click()
  await expect(first).toBeHidden()
  await expect(page.getByText('Виконано: «Надіслати рахунок»')).toBeVisible()
  await page.getByRole('button', { name: 'Скасувати' }).click()
  await expect(first).toBeVisible()

  // Done tasks have a list of their own, and the filter lives in the URL.
  await page.getByRole('checkbox', { name: 'Виконано: Колись потім' }).click()
  await page.getByRole('button', { name: 'Виконані', exact: true }).click()
  await expect(page).toHaveURL(/state=done/)
  await expect(group(page, 'Виконані')).toContainText('Колись потім')
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Відкриті', exact: true }).click()

  await first.click()
  await dialog.getByLabel('Що зробити').fill('Надіслати новий рахунок')
  // The date was not touched, so it is not sent.
  const saving = page.waitForRequest('**/trpc/tasks.update**')
  await dialog.getByRole('button', { name: 'Зберегти' }).click()
  expect((await saving).postData()).not.toContain('"due"')
  await page.getByRole('button', { name: 'Видалити завдання «Надіслати новий рахунок»' }).click()
  await expect(page.getByRole('button', { name: 'Надіслати новий рахунок', exact: true })).toBeHidden()
  await page.getByRole('button', { name: 'Скасувати' }).first().click()
  await expect(page.getByRole('button', { name: 'Надіслати новий рахунок', exact: true })).toBeVisible()
})

test('a list first asked for while a change is being saved still shows the change', async ({ page }) => {
  await signUp(page)
  await call(page, 'tasks.create', { title: 'Колись потім' })
  await page.goto('/tasks')

  // The list is read before the save reaches the server, and answers after it.
  let listed = () => {}
  const read = new Promise<void>((resolve) => {
    listed = resolve
  })
  await page.route(/\/trpc\/[^?]*tasks\.setDone/, async (route) => {
    await read
    await route.continue()
  })
  await page.route(
    /\/trpc\/[^?]*tasks\.list.*done/,
    async (route) => {
      const stale = await route.fetch()
      const saved = page.waitForResponse(/tasks\.setDone/)
      listed()
      await saved
      // The app drops this request once it has heard of the save.
      await route.fulfill({ response: stale }).catch(() => {})
    },
    { times: 1 },
  )
  await page.getByRole('checkbox', { name: 'Виконано: Колись потім' }).click()
  await page.getByRole('button', { name: 'Виконані', exact: true }).click()
  await expect(group(page, 'Виконані')).toContainText('Колись потім')
})

test('moves a task in the calendar by keyboard, menu and drag', async ({ page }) => {
  await signUp(page)
  await call(page, 'tasks.create', {
    title: 'Дзвінок',
    due: { on: '2032-03-10', at: '2032-03-10T09:00:00.000Z' },
  })
  await page.goto('/tasks?view=calendar&day=2032-03-10')
  await expect(page.getByRole('heading', { name: 'Березень 2032' })).toBeVisible()
  await expect(item(page, '2032-03-10', 'Дзвінок')).toHaveText('11:00 Дзвінок')
  await expectAccessible(page)

  // The focus goes with the task.
  await item(page, '2032-03-10', 'Дзвінок').focus()
  await page.keyboard.press('Shift+ArrowRight')
  await expect(item(page, '2032-03-11', 'Дзвінок')).toBeFocused()
  await page.keyboard.press('Shift+ArrowDown')
  await expect(item(page, '2032-03-18', 'Дзвінок')).toBeFocused()

  await page.keyboard.press('m')
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Дата').fill('2032-04-05')
  await dialog.getByRole('button', { name: 'Перенести' }).click()
  await expect(page.getByRole('heading', { name: 'Квітень 2032' })).toBeVisible()
  await expect(item(page, '2032-04-05', 'Дзвінок')).toBeFocused()

  await cell(page, '2032-04-05')
    .getByRole('button', { name: /Перенести та інші дії/ })
    .click()
  await expectAccessible(page)
  await page.getByRole('menuitem', { name: 'На тиждень пізніше' }).click()
  await expect(item(page, '2032-04-12', 'Дзвінок')).toHaveText('11:00 Дзвінок')
  await page.getByRole('button', { name: 'Скасувати' }).first().click()
  await expect(item(page, '2032-04-05', 'Дзвінок')).toBeVisible()

  const from = await item(page, '2032-04-05', 'Дзвінок').boundingBox()
  const to = await cell(page, '2032-04-14').boundingBox()
  if (!from || !to) throw new Error('nothing to drag')
  await page.mouse.move(from.x + 20, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + 40, to.y + 80, { steps: 8 })
  // Told apart by the date: the save of the Undo above may still be on its way.
  const dropped = page.waitForResponse(
    (response) => response.ok() && !!response.request().postData()?.includes('2032-04-14'),
  )
  await page.mouse.up()
  await expect(item(page, '2032-04-14', 'Дзвінок')).toHaveText('11:00 Дзвінок')
  await expect(page.getByRole('dialog')).toBeHidden()

  // The task moves at once: a reload before the save is answered would drop it.
  await dropped
  await page.reload()
  await expect(item(page, '2032-04-14', 'Дзвінок')).toBeVisible()
})

test('lists a full day and lays out an overlapping week', async ({ page }) => {
  await signUp(page)
  for (const [title, at] of [
    ['Перший', '07:00'],
    ['Другий', '07:30'],
    ['Третій', '07:45'],
    ['Четвертий', '12:00'],
    ['Без години', null],
  ]) {
    await call(page, 'tasks.create', { title, due: { on: '2032-03-10', at: at && `2032-03-10T${at}:00.000Z` } })
  }
  await page.goto('/tasks?view=calendar&day=2032-03-10')
  await cell(page, '2032-03-10').getByRole('button', { name: '+2 ще' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog.getByRole('heading', { name: 'Середа, 10 березня' })).toBeVisible()
  await expect(dialog.locator('[data-task]')).toHaveCount(5)
  await expectAccessible(page)
  await page.keyboard.press('Escape')

  await page.getByRole('button', { name: 'Тиждень', exact: true }).click()
  await expect(page).toHaveURL(/span=week/)
  await expect(page.getByRole('button', { name: '+2 ще' })).toBeVisible()
  await expect(page.getByRole('button', { name: /09:00 Перший/ })).toBeVisible()
  await expectAccessible(page)

  // Onto the untimed row, which takes the time away.
  const from = await page.getByRole('button', { name: /14:00 Четвертий/ }).boundingBox()
  const to = await cell(page, '2032-03-11').first().boundingBox()
  if (!from || !to) throw new Error('nothing to drag')
  await page.mouse.move(from.x + 20, from.y + from.height / 2)
  await page.mouse.down()
  await page.mouse.move(to.x + 40, to.y + 10, { steps: 8 })
  await page.mouse.up()
  await expect(item(page, '2032-03-11', 'Четвертий')).toHaveText('Четвертий')
})

test('adds and completes a task from a contact panel', async ({ page }) => {
  await signUp(page)
  const contact = await call(page, 'contacts.create', { name: 'Олена Коваль' })
  await page.goto(`/contacts?contact=${contact.id}`)
  const panel = page.getByRole('dialog', { name: 'Олена Коваль' })
  await expect(panel.getByText('Наступний крок не запланований.')).toBeVisible()

  await panel.getByRole('button', { name: 'Завдання', exact: true }).click()
  const form = page.getByRole('dialog', { name: 'Нове завдання' })
  await expect(form.getByRole('button', { name: 'Прибрати звʼязок: Олена Коваль' })).toBeVisible()
  await form.getByLabel('Що зробити').fill('Надіслати пропозицію')
  await form.getByLabel('Дата').fill(day())
  await form.getByRole('button', { name: 'Зберегти' }).click()
  await expect(panel.getByRole('button', { name: 'Надіслати пропозицію', exact: true })).toBeVisible()
  await expectAccessible(page)

  await panel.getByRole('checkbox', { name: 'Виконано: Надіслати пропозицію' }).click()
  await expect(panel.getByText('Наступний крок не запланований.')).toBeVisible()
  await panel.getByRole('button', { name: 'Скасувати' }).click()
  await expect(panel.getByRole('checkbox', { name: 'Виконано: Надіслати пропозицію' })).not.toBeChecked()

  // A link found by name; Esc closes the suggestions first.
  await call(page, 'companies.create', { name: 'Явір' })
  await page.goto('/tasks')
  await page.getByRole('button', { name: 'Надіслати пропозицію', exact: true }).click()
  const edit = page.getByRole('dialog', { name: 'Завдання' })
  const picker = edit.getByRole('combobox', { name: 'Повʼязано з' })
  await picker.fill('Яв')
  await expect(edit.getByRole('option', { name: /Явір/ })).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(edit.getByRole('listbox')).toBeHidden()
  await expect(edit).toBeVisible()
  await picker.fill('Яв')
  await expect(edit.getByRole('option', { name: /Явір/ })).toBeVisible()
  await page.keyboard.press('Enter')
  await edit.getByRole('button', { name: 'Зберегти' }).click()
  await page.getByRole('button', { name: 'Явір', exact: true }).click()
  await expect(page.getByRole('dialog', { name: 'Явір' })).toBeVisible()
})

test('works on a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signUp(page)
  await call(page, 'tasks.create', { title: 'Підготувати кошторис для клієнта', due: { on: '2032-03-10' } })
  await page.goto('/tasks')
  await expect(page.getByRole('button', { name: 'Підготувати кошторис для клієнта', exact: true })).toBeVisible()
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
  expect(await fits()).toBe(true)
  await expectAccessible(page)

  await page.goto('/tasks?view=calendar&day=2032-03-09')
  await page.getByRole('button', { name: /10 березня, 1 завдання/ }).click()
  await expect(page).toHaveURL(/day=2032-03-10/)
  const list = page.getByRole('region', { name: 'Середа, 10 березня' })
  await expect(list.getByRole('button', { name: 'Підготувати кошторис для клієнта', exact: true })).toBeVisible()
  expect(await fits()).toBe(true)
  await expectAccessible(page)

  await list.getByRole('button', { name: /Перенести та інші дії/ }).click()
  await page.getByRole('menuitem', { name: 'На тиждень пізніше' }).click()
  await expect(page).toHaveURL(/day=2032-03-17/)
  await expect(page.getByRole('button', { name: /17 березня, 1 завдання/ })).toBeVisible()
})
