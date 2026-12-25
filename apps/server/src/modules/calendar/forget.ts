import { and, eq, gt, sql } from 'drizzle-orm'
import type { Db } from '../../platform/db.ts'
import { calendarEvent } from './schema.ts'

/** When an account is disconnected: what was planned can no longer be trusted, what happened stays. */
export async function forgetUpcoming(db: Db, workspaceId: string, accountId: string) {
  await db
    .delete(calendarEvent)
    .where(
      and(
        eq(calendarEvent.workspaceId, workspaceId),
        eq(calendarEvent.accountId, accountId),
        gt(calendarEvent.startsAt, sql`now()`),
      ),
    )
}
