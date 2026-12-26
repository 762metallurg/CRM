import { googleScopes } from '@nytka/shared'
import { and, eq } from 'drizzle-orm'
import { ProviderError } from '../../integrations/channel.ts'
import type { SyncAccount } from '../../integrations/sync.ts'
import type { Db } from '../../platform/db.ts'
import { syncCalendar } from '../calendar/index.ts'
import { googleAccountById, lockGoogleAccount, type Messaging, syncMail } from '../messaging/index.ts'
import type { Google } from './runtime.ts'
import { googleAccount } from './schema.ts'

/**
 * The sync job. The queue never runs two for one account. Each half fails on its own, leaving its cursor where
 * it was and its error code for the settings page.
 */
export async function syncAccount(db: Db, deps: { google: Google; messaging: Messaging }, accountId: string) {
  const { google, messaging } = deps
  const { setup } = google
  const found = setup && (await googleAccountById(db, accountId))
  if (!setup || !found?.sealedToken || !setup.config.allowedEmails.has(found.email)) return
  const ofAccount = and(eq(googleAccount.workspaceId, found.workspaceId), eq(googleAccount.accountId, accountId))
  const [state] = await db.select().from(googleAccount).where(ofAccount)
  if (!state) return
  const account: SyncAccount = {
    id: accountId,
    workspaceId: found.workspaceId,
    email: found.email,
    accessToken: () => google.accessToken(accountId),
  }
  const save = (values: Partial<typeof googleAccount.$inferInsert>) =>
    db.update(googleAccount).set(values).where(ofAccount)

  async function run(name: string, sync: () => Promise<string | null>, saved: (cursor: string | null) => object) {
    try {
      let cursor: string | null
      try {
        cursor = await sync()
      } catch (error) {
        if (!(error instanceof ProviderError && error.code === 'INVALID_TOKEN')) throw error
        // The access token may have been refused early. A new one tells whether the grant still stands.
        await google.accessToken(accountId, { fresh: true })
        cursor = await sync()
      }
      await save(saved(cursor))
      return null
    } catch (error) {
      if (!(error instanceof ProviderError)) console.error(`${name} sync failed:`, error)
      return error instanceof ProviderError ? error.code : 'UNAVAILABLE'
    }
  }

  if (state.scopes.includes(googleScopes.mailRead)) {
    const error = await run(
      'Mail',
      () => syncMail({ db, events: messaging.events, adapter: setup.mail }, account, state.mailCursor),
      (mailCursor) => ({ mailCursor, mailError: null }),
    )
    if (error) await save({ mailError: error })
  }
  if (state.scopes.includes(googleScopes.calendar)) {
    const error = await run(
      'Calendar',
      () =>
        syncCalendar(
          {
            db,
            adapter: setup.calendar,
            stillConnected: (tx) => lockGoogleAccount(tx, accountId, found.sealedToken as string),
          },
          account,
          state.calendarCursor,
        ),
      (calendarCursor) => ({ calendarCursor, calendarError: null }),
    )
    if (error) await save({ calendarError: error })
  }
  await save({ lastSyncedAt: new Date() })
}
