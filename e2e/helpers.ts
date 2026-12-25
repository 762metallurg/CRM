import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'

export async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(violations).toEqual([])
}

/** Creates an account with its own empty workspace and signs in, without going through the form. */
export async function signUp(page: Page, name = 'Олена') {
  const origin = new URL((await page.request.get('/health')).url()).origin
  const response = await page.request.post('/api/auth/sign-up/email', {
    headers: { origin },
    data: { name, email: `e2e-${crypto.randomUUID()}@example.com`, password: 'correct-horse' },
  })
  expect(response.ok()).toBe(true)
}
