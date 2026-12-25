import { buildApp } from './app.ts'
import { createMessaging, deliver, startPolling } from './modules/messaging/index.ts'
import { loadConfig } from './platform/config.ts'
import { createDb } from './platform/db.ts'
import { startJobs } from './platform/jobs.ts'
import { runMigrations } from './platform/migrate.ts'

const config = loadConfig()
const db = createDb(config.databaseUrl)
await runMigrations(db)

const messaging = createMessaging(config)
const queue = await startJobs(config.databaseUrl, (messageId) => deliver(db, messaging, messageId))
messaging.jobs = queue.jobs

const polling = messaging.webhookBase ? null : startPolling(db, messaging)
if (polling) {
  messaging.accountsChanged = () => void polling.refresh()
  await polling.refresh()
}

const app = await buildApp(db, config, { messaging })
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
