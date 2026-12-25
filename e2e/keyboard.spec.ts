import { expect, type Locator, type Page, test } from '@playwright/test'
import { expectAccessible, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

/** Tabs forward until the element has the focus, as a person would. No pointer is used anywhere in this file. */
async function tabTo(page: Page, target: Locator) {
  await expect(target).toBeVisible()
  for (let presses = 0; presses < 60; presses++) {
    if (await target.evaluate((element) => element === document.activeElement)) return
    await page.keyboard.press('Tab')
  }
  await expect(target).toBeFocused()
}

/** Types into the command menu and runs what comes first, once it says what was expected. */
async function command(page: Page, text: string, option: RegExp) {
  await page.keyboard.press('Control+k')
  const menu = page.getByRole('dialog', { name: 'Пошук і команди' })
  await expect(menu.getByRole('combobox')).toBeFocused()
  await page.keyboard.type(text)
  await expect(menu.getByRole('option').first()).toHaveText(option)
  await expect(menu.getByRole('option').first()).toHaveAttribute('aria-selected', 'true')
  await page.keyboard.press('Enter')
  await expect(menu).toBeHidden()
}

test('takes a lead to a won deal with the keyboard alone', async ({ page }) => {
  await signUp(page)
  await page.goto('/')
  await expect(page.getByRole('heading', { name: 'Почніть із першого клієнта' })).toBeVisible()

  // The lead: C, then the contact form.
  await page.keyboard.press('c')
  const create = page.getByRole('dialog', { name: 'Створити' })
  await expect(create.getByRole('combobox')).toBeFocused()
  await page.keyboard.type('контакт')
  await page.keyboard.press('Enter')
  const contactForm = page.getByRole('dialog', { name: 'Новий контакт' })
  await expect(contactForm.getByLabel('Імʼя')).toBeFocused()
  await page.keyboard.type('Олена Коваль')
  await page.keyboard.press('Tab')
  await page.keyboard.type('067 123 45 67')
  await page.keyboard.press('Enter')
  await expect(contactForm).toBeHidden()

  // The deal: on Today it is what C offers first.
  await page.keyboard.press('c')
  await expect(create.getByRole('option').first()).toHaveText(/Нова угода/)
  await page.keyboard.press('Enter')
  const dealForm = page.getByRole('dialog', { name: 'Нова угода' })
  await expect(dealForm.getByLabel('Назва')).toBeFocused()
  await page.keyboard.type('Редизайн сайту')
  await page.keyboard.press('Tab')
  await page.keyboard.type('48000')
  await tabTo(page, dealForm.getByLabel('Контакт'))
  await page.keyboard.type('Олена')
  // The answer for the whole name, not for its first letters.
  await expect(
    dealForm.locator('ul[aria-busy="false"]').getByRole('button', { name: 'Вибрати Олена Коваль' }),
  ).toBeVisible()
  await page.keyboard.press('Enter')
  await expect(dealForm.getByRole('button', { name: 'Прибрати Олена Коваль' })).toBeVisible()
  // Enter cannot send the form before the stages have arrived.
  await expect(dealForm.getByRole('button', { name: 'Створити' })).toBeEnabled()
  // Enter cannot send the form before the stages have arrived.
  await expect(dealForm.getByRole('button', { name: 'Створити' })).toBeEnabled()
  await page.keyboard.press('Enter')
  await expect(dealForm).toBeHidden()

  // The next step, planned from Today.
  const unplanned = page.getByRole('region', { name: /Угоди без наступного кроку/ })
  await expect(unplanned).toContainText('Редизайн сайту')
  await expectAccessible(page)
  const plan = page.getByRole('button', { name: 'Запланувати наступний крок для «Редизайн сайту»' })
  await tabTo(page, plan)
  await page.keyboard.press('Enter')
  const taskForm = page.getByRole('dialog', { name: 'Нове завдання' })
  await expect(taskForm.getByRole('textbox', { name: 'Що зробити' })).toBeFocused()
  await page.keyboard.type('Передзвонити Олені')
  await page.keyboard.press('Enter')
  await expect(taskForm).toBeHidden()
  const due = page.getByRole('region', { name: /На сьогодні/ })
  await expect(due).toContainText('Передзвонити Олені')
  await expect(unplanned).toHaveCount(0)
  // The planned deal left the list with the focus on it, which carries on in the list.
  await expect(due.getByRole('button', { name: 'Передзвонити Олені' })).toBeFocused()
  await expectAccessible(page)

  // Done: the deal is left without a next step again.
  await page.keyboard.press('Shift+Tab')
  await expect(due.getByRole('checkbox', { name: 'Виконано: Передзвонити Олені' })).toBeFocused()
  await page.keyboard.press('Space')
  await expect(due).not.toContainText('Передзвонити Олені')
  await expect(unplanned).toContainText('Редизайн сайту')

  // Through the stages on the board.
  await command(page, 'угоди', /Угоди/)
  await expect(page).toHaveURL('/deals')
  const column = (name: string) => page.getByRole('region', { name, exact: true })
  const card = page.getByRole('button', { name: 'Редизайн сайту', exact: true })
  // Today has a row of the same name, which stays up until the board is ready.
  await expect(column('Нові')).toContainText('Редизайн сайту')
  await page.keyboard.press('j')
  await expect(card).toBeFocused()
  for (const stage of ['Кваліфіковані', 'Пропозиція', 'Перемовини']) {
    await page.keyboard.press('Shift+ArrowRight')
    await expect(column(stage)).toContainText('Редизайн сайту')
    await expect(card).toBeFocused()
  }
  await page.keyboard.press('m')
  await expect(page.getByRole('menu')).toBeVisible()
  await page.keyboard.press('w')
  await expect(card).toHaveCount(0)
  await expect(column('Перемовини').getByRole('button', { name: 'Додати угоду на етап «Перемовини»' })).toBeFocused()

  // The board no longer holds it; search finds it as won, with its whole history.
  await command(page, 'редизайн', /Редизайн сайту.*Виграні/)
  const panel = page.getByRole('dialog', { name: 'Редизайн сайту' })
  await expect(panel).toBeVisible()
  for (const entry of [
    'Угоду створено',
    'Етап: Нові → Кваліфіковані',
    'Етап: Кваліфіковані → Пропозиція',
    'Етап: Пропозиція → Перемовини',
    'Передзвонити Олені',
    'Угоду виграно',
  ])
    await expect(panel.getByText(entry).first()).toBeVisible()
  await expect(panel.getByRole('button', { name: 'Відкрити знову' })).toBeVisible()
  await expectAccessible(page)

  // Finishing a panel's only task leaves the focus on the button that adds the next one.
  const add = panel.getByRole('button', { name: 'Завдання', exact: true })
  await tabTo(page, add)
  await page.keyboard.press('Enter')
  await expect(taskForm.getByRole('textbox', { name: 'Що зробити' })).toBeFocused()
  await page.keyboard.type('Подякувати')
  await page.keyboard.press('Enter')
  const done = panel.getByRole('checkbox', { name: 'Виконано: Подякувати' })
  await tabTo(page, done)
  await page.keyboard.press('Space')
  await expect(done).toHaveCount(0)
  await expect(add).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()
})
