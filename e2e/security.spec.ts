import { expect, type Page, test } from '@playwright/test'
import { post, signUp } from './helpers.ts'

test.use({ locale: 'uk-UA' })

const payload = '<img src=x onerror=alert(1)>'

/** Everything the policy stops, including what the app would otherwise survive quietly. */
async function watch(page: Page) {
  const problems: string[] = []
  page.on('dialog', (dialog) => {
    problems.push(`dialog: ${dialog.message()}`)
    void dialog.dismiss()
  })
  await page.exposeFunction('reportViolation', (violation: string) => problems.push(violation))
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (event) => {
      const report = (window as unknown as { reportViolation: (violation: string) => void }).reportViolation
      report(`${event.violatedDirective} ${event.blockedURI} ${event.sourceFile}:${event.lineNumber}`)
    })
  })
  return problems
}

test('shows stored markup as text, and nothing in the app breaks the content policy', async ({ page }) => {
  const problems = await watch(page)
  await page.goto('/login')
  await expect(page.getByRole('button', { name: 'Увійти' })).toBeVisible()
  // Submitting an empty form runs the schema validation in the browser.
  await page.getByRole('button', { name: 'Увійти' }).click()

  await signUp(page)
  const created = await post(page, '/trpc/contacts.create', { name: payload, companyName: payload })
  const { id } = (await created.json()).result.data
  await post(page, '/trpc/contacts.addNote', { record: { contactId: id }, body: payload })

  await page.goto('/contacts')
  await page.getByRole('button', { name: payload, exact: true }).click()
  const panel = page.getByRole('dialog')
  await expect(panel.getByRole('heading', { name: payload })).toBeVisible()
  await expect(panel.getByRole('listitem').filter({ hasText: payload }).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(panel).toBeHidden()

  await page.keyboard.press('Control+k')
  await page.getByRole('dialog').getByRole('combobox').fill('onerror')
  await expect(page.getByRole('option').filter({ hasText: payload }).first()).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(page.locator('img[src="x"]')).toHaveCount(0)

  // Each writer loads its own library, and a toast adds its own styles.
  for (const format of [/^Excel/, /^PDF/, /^CSV/, /^JSON/]) {
    await page.getByRole('button', { name: 'Експорт', exact: true }).click()
    const dialog = page.getByRole('dialog', { name: 'Експорт контактів' })
    await dialog.getByRole('radio', { name: format }).check()
    const download = page.waitForEvent('download')
    await dialog.getByRole('button', { name: 'Експортувати' }).click()
    await download
    await expect(dialog).toBeHidden()
  }

  expect(problems).toEqual([])
})
