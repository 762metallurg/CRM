import type { EmailAdapter } from '../../integrations/email.ts'
import type { SyncAccount } from '../../integrations/sync.ts'
import type { Db } from '../../platform/db.ts'
import type { Events } from '../../platform/events.ts'

/**
 * Copies mail to and from contacts. Not written yet. Gets the cursor it returned last time (null at first) and
 * returns the next one, which is saved only when it returns. Must be safe to run again from the same cursor.
 */
export async function syncMail(
  _deps: { db: Db; events: Events; adapter: EmailAdapter },
  _account: SyncAccount,
  cursor: string | null,
): Promise<string | null> {
  return cursor
}
