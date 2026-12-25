import AxeBuilder from '@axe-core/playwright'
import { expect, type Page } from '@playwright/test'

export async function expectAccessible(page: Page) {
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze()
  expect(violations).toEqual([])
}

/** A POST as the app itself would send it: the server refuses one without the app's origin. */
export async function post(page: Page, url: string, data: unknown) {
  const origin = new URL((await page.request.get('/health')).url()).origin
  return page.request.post(url, { headers: { origin }, data })
}

/** Creates an account with its own empty workspace and signs in, without going through the form. */
export async function signUp(page: Page, name = 'Олена') {
  const response = await post(page, '/api/auth/sign-up/email', {
    name,
    email: `e2e-${crypto.randomUUID()}@example.com`,
    password: 'correct-horse',
  })
  expect(response.ok()).toBe(true)
}
