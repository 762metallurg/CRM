import pg from 'pg'
import { createDb } from '../platform/db.ts'
import { runMigrations } from '../platform/migrate.ts'
import { testDatabaseUrl } from './database.ts'

export async function recreateDatabase(url: string) {
  const target = new URL(url)
  const name = target.pathname.slice(1)
  if (!/^nytka_[a-z0-9_]+$/.test(name)) throw new Error(`Refusing to drop database "${name}"`)
  const admin = new URL(target)
  admin.pathname = '/postgres'

  const client = new pg.Client({ connectionString: admin.toString() })
  await client.connect()
  await client.query(`drop database if exists ${name} with (force)`)
  await client.query(`create database ${name}`)
  await client.end()

  const db = createDb(url)
  await runMigrations(db)
  await db.$client.end()
}

export default () => recreateDatabase(testDatabaseUrl())

// `node global-setup.ts <name>` prepares another throwaway database, used by the browser tests.
if (import.meta.main) await recreateDatabase(testDatabaseUrl(process.argv[2]))
