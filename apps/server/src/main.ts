import { buildApp } from './app.ts'
import { loadConfig } from './platform/config.ts'
import { createDb } from './platform/db.ts'
import { runMigrations } from './platform/migrate.ts'

const config = loadConfig()
const db = createDb(config.databaseUrl)
await runMigrations(db)

const app = await buildApp(db, config)
await app.listen({ port: config.port, host: config.production ? '0.0.0.0' : '127.0.0.1' })
console.log(`Server listening on port ${config.port}`)

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, async () => {
    await app.close()
    await db.$client.end()
    process.exit(0)
  })
}
