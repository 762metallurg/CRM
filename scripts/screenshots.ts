// Retakes the README's screenshots from the demo of a running app: node scripts/screenshots.ts <address>
// Each run makes two demo copies there.
import { chromium, type Page } from '@playwright/test'

const address = process.argv[2]
if (!address) {
  console.error('Usage: node scripts/screenshots.ts <address of a running app>')
  process.exit(1)
}

const browser = await chromium.launch()

async function demo(button: string, options: Parameters<typeof browser.newContext>[0]) {
  const context = await browser.newContext({ baseURL: address, reducedMotion: 'reduce', ...options })
  const page = await context.newPage()
  await page.goto('/login')
  await page.getByRole('button', { name: button }).click()
  await page.waitForURL((url) => url.pathname === '/', { timeout: 90_000 })
  return page
}

async function shot(page: Page, path: string, name: string) {
  await page.goto(path)
  await page.locator('main').waitFor()
  // The live stream stays open, so wait for what was asked for rather than for a silent network.
  await page.waitForTimeout(2500)
  await page.screenshot({ path: `docs/screenshots/${name}.png` })
}

const desktop = await demo('Try the demo', { locale: 'en-US', viewport: { width: 1280, height: 800 } })
await shot(desktop, '/', 'today')
await shot(desktop, '/deals', 'pipeline')
await shot(desktop, '/reports', 'reports')
await desktop.goto('/inbox')
await desktop.getByRole('main').getByText('Julia Mercer').first().click()
await shot(desktop, desktop.url(), 'inbox')

const phone = await demo('Спробувати демо', {
  locale: 'uk-UA',
  viewport: { width: 390, height: 844 },
  deviceScaleFactor: 2,
  colorScheme: 'dark',
})
await shot(phone, '/', 'phone')

await browser.close()
