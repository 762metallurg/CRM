import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, post, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

const url = '/settings?section=pipelines'

async function call<T = { id: string }>(page: Page, procedure: string, data: unknown): Promise<T> {
  const response = await post(page, `/trpc/${procedure}`, data)
  expect(response.ok(), await response.text()).toBe(true)
  return (await response.json()).result.data
}

const stageNames = (page: Page) =>
  page
    .getByRole('textbox', { name: /^Назва етапу/ })
    .evaluateAll((inputs) => inputs.map((i) => (i as HTMLInputElement).value))

const name = (page: Page, stage: string) => page.getByRole('textbox', { name: `Назва етапу «${stage}»` })
const menu = (page: Page, stage: string) => page.getByRole('button', { name: `Дії з етапом «${stage}»` })
const saved = (page: Page, procedure: string) =>
  page.waitForResponse((response) => response.url().includes(`pipelines.${procedure}`) && response.ok())

/** Opens the section of a new workspace, which gets the usual pipeline. */
async function open(page: Page) {
  await signUp(page)
  await page.goto(url)
  await expect(name(page, 'Нові')).toBeVisible()
}

test('a workspace starts with a pipeline; stages are added and renamed in place', async ({ page }) => {
  await signUp(page)
  await page.goto('/settings')
  await page.getByRole('link', { name: 'Воронки' }).click()
  await expect(page).toHaveURL(url)
  await expect(page.getByRole('combobox', { name: 'Воронка' })).toContainText('Основна воронка')
  await expect(name(page, 'Нові')).toBeVisible()
  expect(await stageNames(page)).toEqual(['Нові', 'Кваліфіковані', 'Пропозиція', 'Перемовини'])
  await expectAccessible(page)

  await page.getByRole('button', { name: '+ Етап' }).click()
  await page.getByRole('textbox', { name: 'Назва нового етапу' }).fill('Договір')
  await page.getByRole('textbox', { name: 'Ймовірність виграшу, %' }).fill('90')
  const added = saved(page, 'addStage')
  await page.keyboard.press('Enter')
  await added
  await expect(page.getByRole('button', { name: '+ Етап' })).toBeFocused()
  await expect(name(page, 'Договір')).toBeEnabled()

  // Esc takes the typing back, Enter saves it.
  await name(page, 'Договір').fill('Чернетка')
  await page.keyboard.press('Escape')
  await expect(name(page, 'Договір')).toHaveValue('Договір')
  await name(page, 'Договір').fill('Підпис')
  const renamed = saved(page, 'updateStage')
  await page.keyboard.press('Enter')
  await renamed

  const probability = page.getByRole('textbox', { name: 'Ймовірність виграшу на етапі «Підпис», %' })
  await probability.fill('120')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alert')).toHaveText('Ціле число від 0 до 100.')
  await probability.fill('95')
  const changed = saved(page, 'updateStage')
  await page.keyboard.press('Enter')
  await changed

  await page.reload()
  await expect(name(page, 'Підпис')).toBeVisible()
  await expect(probability).toHaveValue('95%')
})

test('stages are reordered with the keyboard and from the menu', async ({ page }) => {
  await open(page)
  const handle = page.getByRole('button', { name: 'Змінити порядок етапу «Нові»' })
  const live = page.locator('[id^="DndLiveRegion"]')
  await handle.focus()
  await page.keyboard.press('Space')
  await expect(live).toContainText('Взято етап «Нові»')
  // dnd-kit starts listening for the arrows in a timer set on pickup, after the announcement can already be
  // read. A timer of our own, set later, runs after it.
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve)))
  await page.keyboard.press('ArrowDown')
  await expect(live).toContainText('на позиції 2 з 4')
  const dragged = saved(page, 'reorderStages')
  await page.keyboard.press('Space')
  await dragged
  await expect.poll(() => stageNames(page)).toEqual(['Кваліфіковані', 'Нові', 'Пропозиція', 'Перемовини'])
  await expect(handle).toBeFocused()

  await menu(page, 'Перемовини').press('Enter')
  const moved = saved(page, 'reorderStages')
  await page.getByRole('menuitem', { name: 'Перемістити вище' }).press('Enter')
  await moved
  await expect.poll(() => stageNames(page)).toEqual(['Кваліфіковані', 'Нові', 'Перемовини', 'Пропозиція'])
  await expect(menu(page, 'Перемовини')).toBeFocused()

  await page.reload()
  await expect.poll(() => stageNames(page)).toEqual(['Кваліфіковані', 'Нові', 'Перемовини', 'Пропозиція'])
})

test('stages are dragged with the mouse', async ({ page }) => {
  await open(page)
  const from = await page.getByRole('button', { name: 'Змінити порядок етапу «Перемовини»' }).boundingBox()
  const to = await page.getByRole('button', { name: 'Змінити порядок етапу «Нові»' }).boundingBox()
  if (!from || !to) throw new Error('no handle')
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2)
  await page.mouse.down()
  const moved = saved(page, 'reorderStages')
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 10 })
  // Dropped only once the first place is the target; a busy machine gets there after the pointer does.
  await expect(page.locator('[id^="DndLiveRegion"]')).toContainText('на позиції 1 з 4')
  await page.mouse.up()
  await moved
  await expect.poll(() => stageNames(page)).toEqual(['Перемовини', 'Нові', 'Кваліфіковані', 'Пропозиція'])
})

test('deleting a stage with deals asks where to move them', async ({ page }) => {
  await open(page)
  const response = await page.request.get('/trpc/pipelines.list')
  const stageId = (await response.json()).result.data[0].stages[0].id
  await call(page, 'deals.create', { title: 'Перша', stageId })
  await call(page, 'deals.create', { title: 'Друга', stageId })
  await page.reload()
  await expect(page.getByText('2 угоди')).toBeVisible()

  await menu(page, 'Нові').click()
  await page.getByRole('menuitem', { name: 'Видалити етап' }).click()
  const dialog = page.getByRole('dialog', { name: 'Видалити етап «Нові»?' })
  await dialog.getByLabel('На ньому 2 угоди. Перенести їх на етап:').selectOption('Пропозиція')
  await expectAccessible(page)
  const deleted = saved(page, 'deleteStage')
  await dialog.getByRole('button', { name: 'Видалити етап' }).click()
  await deleted
  await expect(name(page, 'Нові')).toHaveCount(0)
  await expect(page.getByText('2 угоди')).toBeVisible()

  // An empty stage only needs a yes, and Esc keeps it.
  await menu(page, 'Кваліфіковані').click()
  await page.getByRole('menuitem', { name: 'Видалити етап' }).click()
  // Waited for, or Esc could be pressed before there is anything to close.
  await expect(page.getByRole('dialog', { name: 'Видалити етап «Кваліфіковані»?' })).toBeVisible()
  await expect(page.getByRole('dialog').getByRole('combobox')).toHaveCount(0)
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(menu(page, 'Кваліфіковані')).toBeFocused()

  // A pipeline with deals stays.
  await page.getByRole('button', { name: 'Дії з воронкою' }).click()
  await page.getByRole('menuitem', { name: 'Видалити воронку' }).click()
  await expect(page.getByText('У цій воронці є угоди.')).toBeVisible()
})

test('pipelines are added, renamed and deleted with undo', async ({ page }) => {
  await open(page)
  const picker = page.getByRole('combobox', { name: 'Воронка' })
  const actions = page.getByRole('button', { name: 'Дії з воронкою' })

  await page.getByRole('button', { name: '+ Воронка' }).click()
  await page.getByRole('dialog').getByLabel('Назва').fill('Партнери')
  await page.getByRole('dialog').getByRole('button', { name: 'Створити' }).click()
  await expect(picker.locator('option:checked')).toHaveText('Партнери')
  await expect(page).toHaveURL(/pipeline=/)

  await actions.click()
  await page.getByRole('menuitem', { name: 'Перейменувати' }).click()
  const input = page.getByRole('textbox', { name: 'Назва воронки' })
  await expect(input).toBeFocused()
  await input.fill('Дилери')
  const renamed = saved(page, 'rename')
  await page.keyboard.press('Enter')
  await renamed
  await expect(picker).toBeFocused()
  await expect(picker.locator('option:checked')).toHaveText('Дилери')

  await actions.click()
  await page.getByRole('menuitem', { name: 'Видалити воронку' }).click()
  await expect(page.getByText('Воронку «Дилери» видалено')).toBeVisible()
  await expect(picker.locator('option')).toHaveText(['Основна воронка'])
  await page.getByRole('button', { name: 'Повернути' }).click()
  await expect(picker.locator('option:checked')).toHaveText('Дилери')
  // The message hands the focus back as it goes, which would take it from the picker below.
  await expect(page.getByText('Воронку «Дилери» видалено')).toBeHidden()

  // Choosing with the keyboard keeps the focus on the picker.
  await picker.focus()
  await picker.selectOption('Основна воронка')
  await expect(name(page, 'Нові')).toBeVisible()
  await expect(picker).toBeFocused()
})

test('a refused change is taken back and keeps what was typed', async ({ page }) => {
  await open(page)
  await page.route('**/trpc/pipelines.updateStage*', (route) => route.abort('internetdisconnected'))
  await name(page, 'Нові').fill('Ліди')
  await page.keyboard.press('Enter')
  await expect(page.getByText('Не вдалося зберегти.')).toBeVisible()
  await expect(name(page, 'Нові')).toHaveValue('Ліди')
})

test('pipeline settings fit a phone, in both themes and languages', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 800 })
  await signUp(page)
  await page.goto('/settings')
  await page.getByRole('link', { name: 'Воронки' }).click()
  await expect(name(page, 'Нові')).toBeVisible()
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)
  expect(await fits()).toBe(true)
  await expectAccessible(page)

  await page.getByRole('main').getByRole('link', { name: 'Налаштування' }).click()
  await expect(page.getByRole('link', { name: 'Воронки 4 етапи' })).toBeVisible()
  await expectAccessible(page)

  await page.evaluate(() => {
    localStorage.setItem('theme', 'dark')
    localStorage.setItem('locale', 'en')
  })
  await page.goto(url)
  await expect(page.getByRole('textbox', { name: 'Name of stage “Нові”' })).toBeVisible()
  expect(await fits()).toBe(true)
  await expectAccessible(page)
})
