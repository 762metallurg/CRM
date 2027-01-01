// Every screen, filled with the demo's data, against the automated WCAG 2.2 AA checks.
import AxeBuilder from '@axe-core/playwright'
import { expect, type Page, test } from '@playwright/test'
import { post } from './helpers.ts'

const screens = [
  '/',
  '/inbox',
  '/deals',
  '/deals?view=table',
  '/contacts',
  '/companies',
  '/tasks',
  '/tasks?view=calendar',
  '/reports',
  '/automations',
  '/settings',
  '/settings?section=team',
  '/settings?section=pipelines',
  '/settings?section=integrations',
]

/** What is wrong on the screen now, as short lines, so that one run names everything. */
async function problems(page: Page, where: string) {
  // Until the data is on screen there is nothing to check.
  await page.waitForLoadState('networkidle').catch(() => {})
  const { violations } = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze()
  return violations.map((v) => `${where}: ${v.id} ${v.nodes[0]?.target.join(' ')} (${v.nodes.length})`)
}

for (const [size, viewport] of [
  ['desktop', { width: 1280, height: 900 }],
  ['phone', { width: 390, height: 844 }],
] as const) {
  test(`every screen passes the checks in both themes on a ${size}`, async ({ page }) => {
    test.setTimeout(240_000)
    await page.setViewportSize(viewport)
    await page.goto('/login')
    expect((await post(page, '/api/demo', { locale: 'uk' })).ok()).toBe(true)
    const contact = await (await page.request.get('/trpc/contacts.list?input=%7B%7D')).json()
    const chat = await (await page.request.get('/trpc/conversations.list?input=%7B%7D')).json()
    const deal = await (await page.request.get('/trpc/deals.list?input=%7B%7D')).json()
    const all = [
      ...screens,
      `/contacts?contact=${contact.result.data.items[0].id}`,
      `/deals?deal=${deal.result.data.items[0].id}`,
      `/inbox?chat=${chat.result.data.items[0].id}`,
    ]

    const found: string[] = []
    for (const scheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' })
      for (const path of all) {
        await page.goto(path)
        await expect(page.locator('main')).toBeVisible()
        found.push(...(await problems(page, `${scheme} ${path.replace(/=[0-9a-f-]{36}/, '=…')}`)))
      }
    }
    expect(found).toEqual([])
  })
}
