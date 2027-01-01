import { sql } from 'drizzle-orm'
import { fromDrizzle, PgBoss } from 'pg-boss'
import type { Tx } from './context.ts'

const sendQueue = 'messaging.send'
const tickQueue = 'google.tick'
const syncQueue = 'google.sync'
const eventQueue = 'automation.event'
const checkQueue = 'automation.check'
/** Time for an Undo of what set the rule off. */
const eventDelaySeconds = 10
const checkEveryMinutes = 15
const purgeQueue = 'demo.purge'

/** A change that automation rules may act on. */
export type DomainEvent =
  | { type: 'deal.won'; workspaceId: string; dealId: string; closedAt: string }
  | { type: 'lead.new'; workspaceId: string; conversationId: string }

/** Work that waits until the change that asked for it is saved. */
export interface Jobs {
  /** Queued in the same transaction as the message, so neither is lost without the other. */
  sendMessage(tx: Tx, messageId: string): Promise<void>
  emit(tx: Tx, event: DomainEvent): Promise<void>
  /** Runs the time-based rules now rather than at the next scheduled check. */
  checkRules(): Promise<void>
}

export interface AutomationJobs {
  event(event: DomainEvent): Promise<void>
  check(): Promise<void>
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
  automation: AutomationJobs | null = null,
  /** Deletes the demo copies whose time is up. */
  purge: (() => Promise<unknown>) | null = null,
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
  // Retried: a rule's run has a key, so doing it again does nothing.
  await boss.createQueue(eventQueue, { retryLimit: 3, retryDelay: 30 })
  // "stately": one waiting behind the one running, which may have read the rules before the latest change.
  await boss.createQueue(checkQueue, { policy: 'stately', retryLimit: 0, expireInSeconds: 10 * 60 })
  const checkRules = async () => {
    await boss.send(checkQueue, {})
  }
  if (automation) {
    await boss.work<DomainEvent>(eventQueue, { pollingIntervalSeconds: 1 }, async (batch) => {
      for (const job of batch) await automation.event(job.data)
    })
    await boss.work(checkQueue, { pollingIntervalSeconds: 1 }, () => automation.check())
    await boss.schedule(checkQueue, `*/${checkEveryMinutes} * * * *`)
    // A host that was asleep missed its checks.
    await checkRules()
  }
  await boss.createQueue(purgeQueue, { policy: 'stately', retryLimit: 0, expireInSeconds: 10 * 60 })
  if (purge) {
    await boss.work(purgeQueue, async () => void (await purge()))
    await boss.schedule(purgeQueue, '0 * * * *')
    // A host that was asleep missed its hours.
    await boss.send(purgeQueue, {})
  }
  const jobs: Jobs = {
    checkRules,
    async emit(tx, event) {
      await boss.send(eventQueue, event, { db: fromDrizzle(tx, sql), startAfter: eventDelaySeconds })
    },
    async sendMessage(tx, messageId) {
      await boss.send(sendQueue, { messageId }, { db: fromDrizzle(tx, sql) })
    },
  }
  return { jobs, requestSync, stop: () => boss.stop() }
}
