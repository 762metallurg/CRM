import { readFileSync } from 'node:fs'
import { expect, type Page, test } from '@playwright/test'
import { expectAccessible, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

async function call<T = { id: string }>(page: Page, procedure: string, data: unknown): Promise<T> {
  const response = await page.request.post(`/trpc/${procedure}`, { data })
  expect(response.ok(), await response.text()).toBe(true)
  return (await response.json()).result.data
}

async function chooseCsv(page: Page, text: string) {
  const waiting = page.waitForEvent('filechooser')
  await page.getByRole('dialog').getByRole('button', { name: 'Обрати файл' }).click()
  await (await waiting).setFiles({ name: 'contacts.csv', mimeType: 'text/csv', buffer: Buffer.from(text) })
}

test('import refuses a stray quote and lists a row with two bad values once', async ({ page }) => {
  await signUp(page)
  await page.goto('/contacts')
  await page.getByRole('button', { name: 'Імпорт CSV' }).click()
  const dialog = page.getByRole('dialog', { name: 'Імпорт контактів' })

  await chooseCsv(page, 'ПІБ,Телефон\nОлена,"067 123 45 67\nІван,050 987 65 43\n')
  await expect(dialog.getByRole('alert')).toContainText('У рядку 2 лапки не закриті')
  await expectAccessible(page)

  await chooseCsv(page, 'ПІБ;Телефон;Пошта\nОлена;3,80671E+11;olena@@mail\n')
  await dialog.getByRole('button', { name: 'Перевірити' }).click()
  await dialog.getByRole('button', { name: 'Імпортувати 1 рядок' }).click()
  await expect(dialog.getByText('Рядок 2:')).toHaveCount(1)

  const waiting = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Завантажити рядки з відкинутими значеннями' }).click()
  const file = readFileSync(await (await waiting).path(), 'utf8')
  expect(file.trim().split('\r\n')).toHaveLength(2)
})

test('a company panel counts every contact and loads the rest on request', async ({ page }) => {
  await signUp(page)
  const company = await call(page, 'companies.create', { name: 'Явір' })
  for (let i = 0; i < 60; i++) {
    await call(page, 'contacts.create', { name: `Контакт ${i + 1}`, companyId: company.id, channels: [] })
  }
  await page.goto(`/contacts?company=${company.id}`)
  const panel = page.getByRole('dialog')
  await expect(panel.getByText('(60)')).toBeVisible()
  const people = panel.getByRole('button', { name: /^Контакт \d+$/ })
  const more = panel.getByRole('button', { name: 'Показати ще контакти' })
  const before = await people.count()
  expect(before).toBeLessThan(60)
  await more.click()
  await expect(people).toHaveCount(60)
  await expect(more).toBeHidden()
  await expectAccessible(page)
})
