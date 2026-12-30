// What automation rules read about deals.
import type { Currency } from '@nytka/shared'
import { and, asc, eq, gte, inArray, isNull, sql } from 'drizzle-orm'
import type { Db } from '../../platform/db.ts'
// Read-only join: a message from a deal's contact is activity on the deal.
import { contact } from '../contacts/schema.ts'
import { deal, dealContact } from './schema.ts'

/** The latest of the deal's own activity and that of its contacts. */
export const dealActiveSince = sql`greatest(${deal.lastActivityAt}, (
  select max(${contact.lastActivityAt}) from ${dealContact}
  inner join ${contact} on ${contact.id} = ${dealContact.contactId} and ${contact.deletedAt} is null
  where ${dealContact.workspaceId} = ${deal.workspaceId} and ${dealContact.dealId} = ${deal.id}))`

export function idleDeals(
  db: Db,
  workspaceId: string,
  filter: { days: number; stageIds?: string[]; minAmount?: { amount: number; currency: Currency } },
) {
  const { days, stageIds, minAmount } = filter
  return db
    .select({
      id: deal.id,
      title: deal.title,
      ownerId: deal.ownerId,
      /** To the microsecond, as text: it goes into the key of the run. */
      since: sql<string>`extract(epoch from ${dealActiveSince})::text`,
    })
    .from(deal)
    .where(
      and(
        eq(deal.workspaceId, workspaceId),
        isNull(deal.deletedAt),
        eq(deal.status, 'open'),
        sql`${dealActiveSince} < now() - make_interval(days => ${days}::int)`,
        stageIds?.length ? inArray(deal.stageId, stageIds) : undefined,
        minAmount ? and(eq(deal.currency, minAmount.currency), gte(deal.amount, minAmount.amount)) : undefined,
      ),
    )
    .orderBy(asc(deal.lastActivityAt), asc(deal.id))
}

export async function dealFacts(db: Db, workspaceId: string, id: string) {
  const [row] = await db
    .select({
      id: deal.id,
      title: deal.title,
      ownerId: deal.ownerId,
      status: deal.status,
      stageId: deal.stageId,
      amount: deal.amount,
      currency: deal.currency,
    })
    .from(deal)
    .where(and(eq(deal.workspaceId, workspaceId), eq(deal.id, id), isNull(deal.deletedAt)))
  return row
}
