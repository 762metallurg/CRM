// Asks Telegram for messages where it cannot deliver them itself: on a developer's machine.

import { setTimeout as sleep } from 'node:timers/promises'
import { and, eq, isNotNull, isNull } from 'drizzle-orm'
import { ProviderError } from '../../integrations/channel.ts'
import { parseUpdate } from '../../integrations/telegram/adapter.ts'
import type { Db } from '../../platform/db.ts'
import { receive } from './inbound.ts'
import type { Messaging } from './runtime.ts'
import { integrationAccount } from './schema.ts'

export function startPolling(db: Db, messaging: Messaging) {
  const loops = new Map<string, AbortController>()
  let stopped = false

  async function poll(
    account: { id: string; workspaceId: string; token: string; offset: number },
    signal: AbortSignal,
  ) {
    let { offset } = account
    while (!signal.aborted) {
      try {
        const updates = await messaging.telegram.getUpdates(
          account.token,
          offset,
          AbortSignal.any([signal, AbortSignal.timeout(40_000)]),
        )
        for (const update of updates) {
          const { updateId, messages } = parseUpdate(update)
          await receive(db, messaging, account, messages)
          if (updateId !== null) offset = updateId + 1
        }
        if (updates.length)
          await db.update(integrationAccount).set({ pollOffset: offset }).where(eq(integrationAccount.id, account.id))
      } catch (error) {
        if (signal.aborted) return
        if (error instanceof ProviderError && error.code === 'INVALID_TOKEN') {
          await db
            .update(integrationAccount)
            .set({ error: error.code })
            .where(eq(integrationAccount.id, account.id))
            // Nothing waits for this loop, so a failure here must not escape it.
            .catch((failure) => console.error('Polling failed:', failure))
          return
        }
        if (!(error instanceof ProviderError)) console.error('Polling failed:', error)
        await sleep(5000, undefined, { signal }).catch(() => {})
      }
    }
  }

  /** Starts and stops loops to match the connected accounts. */
  async function refresh() {
    const accounts = await db
      .select()
      .from(integrationAccount)
      .where(
        and(
          eq(integrationAccount.provider, 'telegram'),
          isNull(integrationAccount.disconnectedAt),
          isNotNull(integrationAccount.sealedToken),
        ),
      )
    if (stopped) return
    // Restarted even when unchanged: connecting again may have brought a new token.
    for (const loop of loops.values()) loop.abort()
    loops.clear()
    for (const account of accounts) {
      const abort = new AbortController()
      loops.set(account.id, abort)
      let token: string
      try {
        token = messaging.box.open(account.sealedToken as string, account.id)
      } catch {
        // Sealed with another key, as after copying a database. It has to be connected again.
        await db.update(integrationAccount).set({ error: 'INVALID_TOKEN' }).where(eq(integrationAccount.id, account.id))
        continue
      }
      void poll({ id: account.id, workspaceId: account.workspaceId, token, offset: account.pollOffset }, abort.signal)
    }
  }

  return {
    refresh,
    stop() {
      stopped = true
      for (const loop of loops.values()) loop.abort()
    },
  }
}
