import { existsSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'
import { testDatabaseUrl } from './apps/server/src/test/database.ts'

// The same local settings the dev server reads, such as a database on another port.
const envFile = new URL('.env', import.meta.url)
if (existsSync(envFile)) process.loadEnvFile(envFile)

// Parallel checkouts set these so their runs do not share a port or a database.
const port = Number(process.env.E2E_PORT ?? 3100)
const database = `nytka_e2e${process.env.TEST_DB_SUFFIX ?? ''}`
const url = `http://localhost:${port}`
const telegramPort = port + 1000
const telegram = `http://127.0.0.1:${telegramPort}`

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  // Reduced motion switches colour transitions off, so contrast is never measured halfway through a fade.
  use: { baseURL: url, trace: 'retain-on-failure', contextOptions: { reducedMotion: 'reduce' } },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  // Runs against the production build served by one process, the same shape as the deployment.
  webServer: [
    {
      command: `node e2e/fake-telegram.ts ${telegramPort}`,
      url: `${telegram}/health`,
      reuseExistingServer: false,
    },
    {
      command: `pnpm build && node apps/server/src/test/global-setup.ts ${database} && node apps/server/src/main.ts`,
      url: `${url}/health`,
      env: { DATABASE_URL: testDatabaseUrl(database), PORT: String(port), APP_URL: url, TELEGRAM_API_URL: telegram },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
})
