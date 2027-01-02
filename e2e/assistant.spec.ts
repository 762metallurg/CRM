import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, post, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

const panel = (page: Page) => page.getByRole('dialog', { name: 'Асистент' })
/** What is on screen to read, without the copy announced to screen readers. */
const chat = (page: Page) => panel(page).getByRole('region', { name: 'Асистент' })
const field = (page: Page) => panel(page).getByRole('textbox', { name: 'Ваше запитання' })
const send = (page: Page) => panel(page).getByRole('button', { name: 'Надіслати' })

async function ask(page: Page, text: string) {
  // Enter does nothing while a reply is still being written, and its words show before it is over.
  await expect(panel(page).getByRole('button', { name: 'Зупинити' })).toHaveCount(0)
  await field(page).fill(text)
  await field(page).press('Enter')
}

test('asks, opens a record from the answer and keeps the chat', async ({ page }) => {
  await signUp(page)
  await post(page, '/trpc/contacts.create', { name: 'Ірина Коваль', channels: [] })
  await page.goto('/')
  await page.getByRole('button', { name: 'Асистент' }).click()
  await expect(field(page)).toBeFocused()
  await expectAccessible(page)

  await ask(page, 'Знайди Ірина')
  await expect(panel(page).getByText('Виконано пошук')).toBeVisible()
  // The model's words stay words, links included.
  await expect(chat(page).getByText('[посилання](https://example.com)')).toBeVisible()
  await expect(panel(page).getByRole('link')).toHaveCount(0)
  await expectAccessible(page)

  await panel(page).getByRole('button', { name: 'Контакт: Ірина Коваль' }).click()
  await expect(page.getByRole('dialog', { name: 'Ірина Коваль' })).toBeVisible()
  await expect(panel(page)).toHaveCount(0)

  // Asked from the record's panel, the question carries the record.
  await page.getByRole('button', { name: 'Запитати асистента' }).click()
  await expect(panel(page).getByText('Відкрито: Ірина Коваль')).toBeVisible()
  await expect(chat(page).getByText('[посилання](https://example.com)')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel(page)).toHaveCount(0)
  await expect(page.getByRole('dialog', { name: 'Ірина Коваль' })).toBeVisible()

  // After a reload the chat is found among the earlier ones.
  await page.goto('/')
  // The key does nothing until the server has said there is an assistant, as the button shows.
  await expect(page.getByRole('button', { name: 'Асистент' })).toBeVisible()
  await page.locator('#content').focus()
  await page.keyboard.press('a')
  await panel(page).getByRole('button', { name: 'Чати' }).click()
  await page
    .getByRole('dialog', { name: 'Чати' })
    .getByRole('button', { name: /Знайди Ірина/ })
    .click()
  await expect(panel(page).getByRole('button', { name: 'Контакт: Ірина Коваль' })).toBeVisible()
})

test('stops a reply and says when one fails, without losing the question', async ({ page }) => {
  await signUp(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Асистент' }).click()

  await ask(page, 'Зависни')
  await expect(chat(page).getByText('Думаю над цим')).toBeVisible()
  await field(page).fill('Наступне')
  await panel(page).getByRole('button', { name: 'Зупинити' }).click()
  await expect(panel(page).getByText('Зупинено.')).toBeVisible()
  await expect(field(page)).toHaveValue('Наступне')

  await send(page).click()
  await expect(chat(page).getByText('Гаразд.')).toBeVisible()
  // The stopped exchange stays, once.
  await expect(panel(page).getByRole('paragraph').filter({ hasText: 'Ви: Зависни' })).toHaveCount(1)

  await ask(page, 'Зламайся')
  await expect(panel(page).getByRole('alert')).toContainText('Модель не відповіла')
  await expect(panel(page).getByRole('button', { name: 'Спробувати ще раз' })).toBeVisible()
  await expectAccessible(page)
})

test('fills the screen of a phone and opens from the menu', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await signUp(page)
  await page.goto('/')
  await page.getByRole('button', { name: 'Відкрити меню' }).click()
  await page.getByRole('button', { name: 'Асистент' }).click()
  await expect(panel(page)).toBeVisible()
  expect((await panel(page).boundingBox())?.width).toBe(390)
  await panel(page).getByRole('button', { name: 'Які завдання прострочені?' }).click()
  await expect(chat(page).getByText('Гаразд.')).toBeVisible()
  await expectAccessible(page)
})
