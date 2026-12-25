import { fileURLToPath } from 'node:url'
import { migrate } from 'drizzle-orm/node-postgres/migrator'
import { loadConfig } from './config.ts'
import { createDb, type Db } from './db.ts'

const migrationsFolder = fileURLToPath(new URL('../../drizzle', import.meta.url))

export async function runMigrations(db: Db) {
  await db.$client.query('create extension if not exists pg_trgm')
  await migrate(db, { migrationsFolder })
}

if (import.meta.main) {
  const db = createDb(loadConfig().databaseUrl)
  await runMigrations(db)
  await db.$client.end()
  console.log('Migrations applied')
}
