import { drizzle } from 'drizzle-orm/node-postgres'
import pg from 'pg'

export function createDb(databaseUrl: string) {
  const pool = new pg.Pool({ connectionString: databaseUrl })
  // A managed database drops connections when it suspends. Without listeners that kills the process.
  pool.on('error', (error) => console.error('Idle database connection lost:', error.message))
  // The pool stops listening while a client is checked out; its next query still reports the failure.
  pool.on('connect', (client) => client.on('error', () => {}))
  return drizzle({ client: pool })
}

export type Db = ReturnType<typeof createDb>
