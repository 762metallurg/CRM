// For sample data only: see the deals module's backdate.ts.
import { and, eq } from 'drizzle-orm'
import type { Db } from '../../platform/db.ts'
import { activity } from './schema.ts'

/** Moves the deal's timeline entries to the day it is said to have started. */
export async function backdateDealActivity(db: Db, workspaceId: string, dealId: string, at: Date) {
  await db
    .update(activity)
    .set({ occurredAt: at })
    .where(and(eq(activity.workspaceId, workspaceId), eq(activity.dealId, dealId)))
}
