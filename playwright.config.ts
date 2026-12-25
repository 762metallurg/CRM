import { existsSync } from 'node:fs'
import { defineConfig, devices } from '@playwright/test'
import { testDatabaseUrl } from './apps/server/src/test/database.ts'

// The same local settings the dev server reads, such as a database on another port.
const envFile = new URL('.env', import.meta.url)
if (existsSync(envFile)) process.loadEnvFile(envFile)

const port = 3100
const url = `http://localhost:${port}`

export default defineConfig({
  testDir: 'e2e',
  forbidOnly: !!process.env.CI,
  // Reduced motion switches colour transitions off, so contrast is never measured halfway through a fade.
  use: { baseURL: url, trace: 'retain-on-failure', contextOptions: { reducedMotion: 'reduce' } },
  projects: [{ name: 'chromium', use: devices['Desktop Chrome'] }],
  // Runs against the production build served by one process, the same shape as the deployment.
  webServer: {
    command: 'pnpm build && node apps/server/src/test/global-setup.ts nytka_e2e && node apps/server/src/main.ts',
    url: `${url}/health`,
    env: { DATABASE_URL: testDatabaseUrl('nytka_e2e'), PORT: String(port), APP_URL: url },
    reuseExistingServer: false,
    timeout: 120_000,
  },
})
