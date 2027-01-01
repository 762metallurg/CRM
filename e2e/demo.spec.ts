import { expect, test } from '@playwright/test'
import { expectAccessible } from './helpers.ts'

test.use({ locale: 'uk-UA' })

test('one click gives a filled copy, where nothing real can be connected', async ({ page }) => {
  await page.goto('/login')
  await expectAccessible(page)
  await page.getByRole('button', { name: 'Спробувати демо' }).click()

  await expect(page.getByText('Демокопія з вигаданими даними.')).toBeVisible({ timeout: 30_000 })
  await expectAccessible(page)
  await page.screenshot({ path: 'test-results/demo-today.png', fullPage: true })

  await page.goto('/reports')
  await expect(page.getByRole('heading', { name: /Угоди, що застоялися/ })).toBeVisible()
  await page.screenshot({ path: 'test-results/demo-reports.png', fullPage: true })

  await page.goto('/settings?section=integrations')
  await expect(page.getByText('У демо не можна підключати справжні акаунти.')).toBeVisible()

  await page.goto('/contacts')
  await expect(page.getByRole('heading', { name: 'Контакти', level: 1 })).toBeVisible()
  await expect(page.getByRole('button', { name: /Імпорт/ })).toHaveCount(0)

  await page.getByRole('button', { name: 'Вийти з демо' }).click()
  await expect(page.getByRole('button', { name: 'Спробувати демо' })).toBeVisible()
})
