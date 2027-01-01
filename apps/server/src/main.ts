import { googleSyncMinutes } from '@nytka/shared'
import { buildApp } from './app.ts'
import { runEvent, runScheduled } from './modules/automation/index.ts'
import { createGoogle, syncAccount } from './modules/google/index.ts'
import { purgeExpiredDemos } from './modules/identity/index.ts'
import { createMessaging, deliver, liveGoogleAccounts, startPolling } from './modules/messaging/index.ts'
import { loadConfig } from './platform/config.ts'
import { createDb } from './platform/db.ts'
import { startJobs } from './platform/jobs.ts'
import { runMigrations } from './platform/migrate.ts'

const config = loadConfig()
const db = createDb(config.databaseUrl)
await runMigrations(db)

const messaging = createMessaging(config)
const google = createGoogle(db, config, messaging)
const queue = await startJobs(
  config.databaseUrl,
  (messageId) => deliver(db, messaging, messageId),
  google.setup && {
    everyMinutes: googleSyncMinutes,
    accounts: async () => (await liveGoogleAccounts(db)).filter((a) => a.sealedToken).map((a) => a.id),
    run: (accountId) => syncAccount(db, { google, messaging }, accountId),
  },
  { event: (event) => runEvent(db, messaging, event), check: () => runScheduled(db) },
  () => purgeExpiredDemos(db),
)
messaging.jobs = queue.jobs
google.requestSync = queue.requestSync

const polling = messaging.webhookBase ? null : startPolling(db, messaging)
if (polling) {
  messaging.accountsChanged = () => void polling.refresh()
  await polling.refresh()
}

const app = await buildApp(db, config, { messaging, google })
await app.listen({ port: config.port, host: config.production ? '0.0.0.0' : '127.0.0.1' })
console.log(`Server listening on port ${config.port}`)

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    polling?.stop()
    await app.close()
    await queue.stop()
    await db.$client.end()
    process.exit(0)
  })
}
