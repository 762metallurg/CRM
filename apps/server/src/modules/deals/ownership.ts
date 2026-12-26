import { and, eq } from 'drizzle-orm'
import type { Tx } from '../../platform/context.ts'
import { deal } from './schema.ts'

/** Gives one person's deals, closed and deleted ones included, to another. */
export async function reassignDeals(tx: Tx, workspaceId: string, from: string, to: string) {
  await tx
    .update(deal)
    .set({ ownerId: to })
    .where(and(eq(deal.workspaceId, workspaceId), eq(deal.ownerId, from)))
}

export const hasDeals = async (tx: Tx, workspaceId: string) =>
  (await tx.$count(deal, eq(deal.workspaceId, workspaceId))) > 0
