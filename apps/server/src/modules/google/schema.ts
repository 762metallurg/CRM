import { foreignKey, pgTable, text, uuid } from 'drizzle-orm/pg-core'
import { time } from '../../platform/columns.ts'
// Schema files may reference other modules' tables, for foreign keys only.
import { workspace } from '../identity/schema.ts'
import { integrationAccount } from '../messaging/schema.ts'

/** What only a Google account needs, beside its `integration_account` row. */
export const googleAccount = pgTable(
  'google_account',
  {
    accountId: uuid('account_id').primaryKey(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    /** The scopes that were granted. */
    scopes: text('scopes').array().notNull(),
    /** Where each sync got to. Its format belongs to the sync function. */
    mailCursor: text('mail_cursor'),
    calendarCursor: text('calendar_cursor'),
    /** A `ProviderError` code from the last run; null when it went well. */
    mailError: text('mail_error'),
    calendarError: text('calendar_error'),
    lastSyncedAt: time('last_synced_at'),
  },
  (t) => [
    foreignKey({
      columns: [t.workspaceId, t.accountId],
      foreignColumns: [integrationAccount.workspaceId, integrationAccount.id],
    }).onDelete('cascade'),
  ],
)
