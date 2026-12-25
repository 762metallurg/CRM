import { sql } from 'drizzle-orm'
import { fromDrizzle, PgBoss } from 'pg-boss'
import type { Tx } from './context.ts'

const sendQueue = 'messaging.send'

/** Work that waits until the change that asked for it is saved. */
export interface Jobs {
  /** Queued in the same transaction as the message, so neither is lost without the other. */
  sendMessage(tx: Tx, messageId: string): Promise<void>
}

export async function startJobs(databaseUrl: string, deliver: (messageId: string) => Promise<void>) {
  const boss = new PgBoss(databaseUrl)
  boss.on('error', (error) => console.error('Job queue:', error.message))
  await boss.start()
  // No automatic retry: a provider cannot tell a repeat from a new message. The sender sees it failed.
  await boss.createQueue(sendQueue, { retryLimit: 0 })
  await boss.work<{ messageId: string }>(sendQueue, { pollingIntervalSeconds: 0.5 }, async (batch) => {
    for (const job of batch) await deliver(job.data.messageId)
  })
  const jobs: Jobs = {
    async sendMessage(tx, messageId) {
      await boss.send(sendQueue, { messageId }, { db: fromDrizzle(tx, sql) })
    },
  }
  return { jobs, stop: () => boss.stop() }
}
