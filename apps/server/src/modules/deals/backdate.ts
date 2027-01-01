// For sample data only: the API dates everything "now", and a demo needs a past for reports and warnings.
import { and, asc, eq } from 'drizzle-orm'
import type { Db } from '../../platform/db.ts'
import { deal, dealStageHistory } from './schema.ts'

export interface DealPast {
  createdAt: Date
  /** When it was won or lost. Only for a closed deal. */
  closedAt: Date | null
  lastActivityAt: Date
}

/** Dates the deal's creation, and spreads what happened to it since evenly up to its closing or latest activity. */
export async function backdateDeal(db: Db, workspaceId: string, dealId: string, past: DealPast) {
  const { createdAt, closedAt, lastActivityAt } = past
  const own = and(eq(dealStageHistory.workspaceId, workspaceId), eq(dealStageHistory.dealId, dealId))
  await db.transaction(async (tx) => {
    const history = await tx
      .select({ id: dealStageHistory.id })
      .from(dealStageHistory)
      .where(own)
      .orderBy(asc(dealStageHistory.id))
    const end = (closedAt ?? lastActivityAt).getTime()
    const step = (end - createdAt.getTime()) / Math.max(history.length - 1, 1)
    for (const [i, row] of history.entries()) {
      const changedAt = new Date(createdAt.getTime() + step * i)
      await tx
        .update(dealStageHistory)
        .set({ changedAt })
        .where(and(own, eq(dealStageHistory.id, row.id)))
    }
    await tx
      .update(deal)
      .set({ createdAt, closedAt, lastActivityAt })
      .where(and(eq(deal.workspaceId, workspaceId), eq(deal.id, dealId)))
  })
}
