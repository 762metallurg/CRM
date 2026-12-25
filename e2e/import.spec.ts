import { readFileSync } from 'node:fs'
import { expect, type Locator, type Page, test } from '@playwright/test'
import { expectAccessible, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

const cp1251 = (text: string) =>
  Buffer.from(
    [...text].map((c) => {
      const code = c.charCodeAt(0)
      if (code < 128) return code
      if (code >= 0x410 && code <= 0x44f) return code - 0x350
      return ({ і: 0xb3, І: 0xb2, ї: 0xbf, є: 0xba } as Record<string, number>)[c] ?? 63
    }),
  )

async function choose(page: Page, dialog: Locator, name: string, buffer: Buffer) {
  const waiting = page.waitForEvent('filechooser')
  await dialog.getByRole('button', { name: 'Обрати файл' }).click()
  await (await waiting).setFiles({ name, mimeType: 'text/csv', buffer })
}

async function downloaded(page: Page, button: string) {
  const waiting = page.waitForEvent('download')
  await page.getByRole('button', { name: button }).click()
  return readFileSync(await (await waiting).path(), 'utf8')
}

async function exported(page: Page, format: RegExp) {
  await page.getByRole('button', { name: 'Експорт', exact: true }).click()
  const dialog = page.getByRole('dialog', { name: 'Експорт контактів' })
  await dialog.getByRole('radio', { name: format }).check()
  const waiting = page.waitForEvent('download')
  await dialog.getByRole('button', { name: 'Експортувати' }).click()
  const file = await waiting
  await expect(dialog).toBeHidden()
  return { name: file.suggestedFilename(), bytes: readFileSync(await file.path()) }
}

const openImport = (page: Page) => page.getByRole('button', { name: 'Імпорт CSV' })
const importDialog = (page: Page) => page.getByRole('dialog', { name: 'Імпорт контактів' })

test('imports a Windows-1251 file, reports what was left out, and exports', async ({ page }) => {
  await signUp(page)
  await page.goto('/contacts')
  const open = openImport(page)
  await open.click()
  const dialog = importDialog(page)
  await expectAccessible(page)

  await choose(page, dialog, 'contacts.xlsx', Buffer.from('PK\u0003\u0004xx'))
  await expect(dialog.getByRole('alert')).toContainText('contacts.xlsx')
  await expectAccessible(page)

  await choose(
    page,
    dialog,
    'contacts.csv',
    cp1251(
      'ПІБ;Мобільний;E-mail;Фірма;Коментар\r\nОлена Коваль;067 123 45 67;olena@yavir.ua;ТОВ Явір;з виставки\r\n;050;;;\r\nІван;+380 50 987 65 43;ivan@@mail;;\r\n=1+1;;;;\r\n',
    ),
  )
  await expect(dialog.getByLabel('ПІБ')).toHaveValue('name')
  await expect(dialog.getByLabel('Фірма')).toHaveValue('company')
  await expect(dialog.getByLabel('Коментар')).toHaveValue('comment')
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Перевірити' }).click()
  await expect(dialog.getByRole('heading', { name: 'Імпорт контактів' })).toBeFocused()
  await expect(dialog.getByRole('cell', { name: 'з виставки' })).toBeVisible()
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Імпортувати 4 рядки' }).click()
  await expect(dialog.getByText('Рядок 3: Немає імені')).toBeVisible()
  await expect(dialog.getByText('Рядок 4: Неправильну пошту не збережено')).toBeVisible()
  await expectAccessible(page)
  expect(await downloaded(page, 'Завантажити пропущені рядки')).not.toContain('ivan@@mail')
  expect(await downloaded(page, 'Завантажити рядки з відкинутими значеннями')).toContain('ivan@@mail')
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(open).toBeFocused()

  // The comment is a note on the new contact.
  await page.getByRole('button', { name: 'Олена Коваль', exact: true }).click()
  await expect(page.getByRole('dialog').getByText('з виставки')).toBeVisible()
  await page.keyboard.press('Escape')

  const exportButton = page.getByRole('button', { name: 'Експорт', exact: true })
  await exportButton.click()
  await expect(page.getByRole('dialog').getByRole('radio', { name: 'Excel (.xlsx)' })).toBeChecked()
  await expectAccessible(page)
  await page.keyboard.press('Escape')
  await expect(exportButton).toBeFocused()

  // Each of the large writers loads only when asked for, so this is where a broken build would show.
  const xlsx = await exported(page, /^Excel/)
  expect(xlsx.name).toMatch(/^nytka-contacts-.*\.xlsx$/)
  expect(xlsx.bytes.subarray(0, 2).toString()).toBe('PK')
  expect((await exported(page, /^PDF/)).bytes.subarray(0, 5).toString()).toBe('%PDF-')
  expect(JSON.parse((await exported(page, /^JSON/)).bytes.toString())).toContainEqual(
    expect.objectContaining({ name: 'Олена Коваль', phones: ['067 123 45 67'] }),
  )

  const csv = (await exported(page, /^CSV/)).bytes.toString()
  expect(csv.charCodeAt(0)).toBe(0xfeff)
  expect(csv).toContain('"Олена Коваль";"ТОВ Явір";"olena@yavir.ua";"\t067 123 45 67"')
  expect(csv).toContain('"\t=1+1"')

  await page.goto('/contacts?q=%D0%BE%D0%BB%D0%B5%D0%BD%D0%B0')
  expect((await exported(page, /^CSV/)).bytes.toString().trim().split('\r\n')).toHaveLength(2)

  await page.setViewportSize({ width: 375, height: 700 })
  await openImport(page).click()
  await choose(page, dialog, 'c.csv', Buffer.from('Name,Phone\nA,0671112233\n'))
  await expectAccessible(page)
})

test('continues after a lost connection, warning that the last batch may be saved', async ({ page }) => {
  await signUp(page)
  await page.goto('/contacts')
  await openImport(page).click()
  const dialog = importDialog(page)
  const rows = Array.from({ length: 600 }, (_, i) => `Контакт ${i},c${i}@x.example`)
  await choose(page, dialog, 'many.csv', Buffer.from(`Name,Email\n${rows.join('\n')}\n`))
  await dialog.getByRole('button', { name: 'Перевірити' }).click()

  // The first batch arrives; the second is saved, but its answer is lost.
  let requests = 0
  await page.route('**/trpc/contacts.import**', async (route) => {
    if (++requests !== 2) return route.continue()
    await route.fetch()
    await route.abort('internetdisconnected')
  })
  await dialog.getByRole('button', { name: /Імпортувати/ }).click()
  await expect(dialog.getByRole('alert')).toContainText('Залишилося 100 рядків')
  await expect(dialog.getByRole('alert')).toContainText('Остання порція могла вже зберегтися')
  await expectAccessible(page)
  await dialog.getByRole('button', { name: 'Продовжити імпорт' }).click()
  // Rows with an address are recognised the second time, so none is created twice.
  await expect(dialog.getByText('Рядок 502: Дублікат пошти')).toBeVisible()
  await expect(dialog.locator('dd')).toHaveText(['500', '100'])
  await dialog.getByRole('button', { name: 'До контактів' }).click()
  await expect(page.getByText('з 600 контактів')).toBeVisible()
})
