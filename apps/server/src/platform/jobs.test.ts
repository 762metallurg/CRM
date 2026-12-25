import { sql } from 'drizzle-orm'
import { fromDrizzle, PgBoss } from 'pg-boss'
import { afterAll, beforeAll, expect, it } from 'vitest'
import { testDatabaseUrl } from '../test/database.ts'
import { createDb } from './db.ts'

// Domain events must be saved or lost together with the change that caused them.
const db = createDb(testDatabaseUrl())
const boss = new PgBoss(testDatabaseUrl())
const queue = 'spike'

beforeAll(async () => {
  await boss.start()
  await boss.createQueue(queue)
})

afterAll(async () => {
  await boss.stop()
  await db.$client.end()
})

const queued = async () => {
  const { rows } = await db.$client.query('select count(*)::int as n from pgboss.job where name = $1', [queue])
  return rows[0].n as number
}

it('drops the job when the transaction rolls back and keeps it on commit', async () => {
  await expect(
    db.transaction(async (tx) => {
      await boss.send(queue, {}, { db: fromDrizzle(tx, sql) })
      throw new Error('rollback')
    }),
  ).rejects.toThrow('rollback')
  expect(await queued()).toBe(0)

  await db.transaction(async (tx) => {
    await boss.send(queue, {}, { db: fromDrizzle(tx, sql) })
  })
  expect(await queued()).toBe(1)
})
