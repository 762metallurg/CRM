import type { CalendarAdapter } from '../../integrations/calendar.ts'
import type { SyncAccount } from '../../integrations/sync.ts'
import type { Db } from '../../platform/db.ts'

/**
 * Copies changed meetings. Not written yet. Gets the cursor it returned last time (null at first) and returns
 * the next one, which is saved only when it returns. Must be safe to run again from the same cursor.
 */
export async function syncCalendar(
  _deps: { db: Db; adapter: CalendarAdapter },
  _account: SyncAccount,
  cursor: string | null,
): Promise<string | null> {
  return cursor
}
