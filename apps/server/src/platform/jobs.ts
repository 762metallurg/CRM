import { sql } from 'drizzle-orm'
import { fromDrizzle, PgBoss } from 'pg-boss'
import type { Tx } from './context.ts'

const sendQueue = 'messaging.send'
const tickQueue = 'google.tick'
const syncQueue = 'google.sync'

/** Work that waits until the change that asked for it is saved. */
export interface Jobs {
  /** Queued in the same transaction as the message, so neither is lost without the other. */
  sendMessage(tx: Tx, messageId: string): Promise<void>
}

export interface SyncJobs {
  /** The accounts that each tick queues a sync for. */
  accounts(): Promise<string[]>
  run(accountId: string): Promise<void>
}

export async function startJobs(
  databaseUrl: string,
  deliver: (messageId: string) => Promise<void>,
  /** Null when there is nothing to sync. */
  sync: (SyncJobs & { everyMinutes: number }) | null = null,
) {
  const boss = new PgBoss(databaseUrl)
  boss.on('error', (error) => console.error('Job queue:', error.message))
  await boss.start()
  // No automatic retry: a provider cannot tell a repeat from a new message. The sender sees it failed.
  await boss.createQueue(sendQueue, { retryLimit: 0 })
  await boss.work<{ messageId: string }>(sendQueue, { pollingIntervalSeconds: 0.5 }, async (batch) => {
    for (const job of batch) await deliver(job.data.messageId)
  })
  // "exclusive": one job per account, waiting or running, so runs never overlap and asking again while one
  // is under way does nothing. A run lost with its process frees the account when it expires.
  await boss.createQueue(syncQueue, { policy: 'exclusive', retryLimit: 0, expireInSeconds: 10 * 60 })
  await boss.createQueue(tickQueue, { policy: 'exclusive', retryLimit: 0 })
  const requestSync = async (accountId: string) => {
    await boss.send(syncQueue, { accountId }, { singletonKey: accountId })
  }
  if (sync) {
    await boss.work<{ accountId: string }>(syncQueue, { pollingIntervalSeconds: 1 }, async (batch) => {
      for (const job of batch) await sync.run(job.data.accountId)
    })
    await boss.work(tickQueue, async () => {
      for (const accountId of await sync.accounts()) await requestSync(accountId)
    })
    await boss.schedule(tickQueue, `*/${sync.everyMinutes} * * * *`)
  } else {
    await boss.unschedule(tickQueue)
  }
  const jobs: Jobs = {
    async sendMessage(tx, messageId) {
      await boss.send(sendQueue, { messageId }, { db: fromDrizzle(tx, sql) })
    },
  }
  return { jobs, requestSync, stop: () => boss.stop() }
}
