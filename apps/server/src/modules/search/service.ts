import type { TimelineRecord } from '@nytka/shared'
import { sql } from 'drizzle-orm'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import { colleagueMatches, companyMatches, contactMatches, dealMatches, noteMatches } from './queries.ts'
import { searchWords, snippet } from './terms.ts'

/** How alike a word must be to count as a typo. The default, 0.6, misses one wrong letter in a short name. */
const typoThreshold = 0.4
/** Notes are matched exactly, and two letters appear in almost every one. */
const minNoteWordLength = 3

/**
 * Both settings last until the transaction ends, so they cannot leak to other users of the connection. One
 * statement, to spare a round trip to the database.
 *
 * Sequential scans are off because the planner prices a fuzzy match like a plain comparison, so it would read
 * a table of thousands of names row by row although the trigram index answers many times faster.
 */
export async function tuneForSearch(tx: Tx) {
  await tx.execute(sql`select set_config('pg_trgm.word_similarity_threshold', ${String(typoThreshold)}, true),
    set_config('enable_seqscan', 'off', true)`)
}

export async function globalSearch(ctx: ServiceContext, query: string) {
  const words = searchWords(query)
  if (words.length === 0) return { contacts: [], companies: [], deals: [], notes: [] }

  return ctx.db.transaction(async (tx) => {
    await tuneForSearch(tx)
    const contacts = await contactMatches(tx, ctx, words)
    const companies = await companyMatches(tx, ctx, words)
    const colleagues = await colleagueMatches(
      tx,
      ctx,
      companies.map((c) => c.id),
      contacts.map((c) => c.id),
    )
    const deals = await dealMatches(tx, ctx, words)
    const found = words.some((word) => word.length >= minNoteWordLength) ? await noteMatches(tx, ctx, words) : []

    const notes = found.map((row) => {
      const record: TimelineRecord = row.dealId
        ? { dealId: row.dealId }
        : row.contactId
          ? { contactId: row.contactId }
          : { companyId: row.companyId ?? '' }
      const name = (row.dealId ? row.dealTitle : row.contactId ? row.contactName : row.companyName) ?? ''
      return { id: row.id, record, name, snippet: snippet(row.body, words) }
    })
    return {
      contacts: [
        ...contacts.map((c) => ({ ...c, viaCompany: false })),
        ...colleagues.map((c) => ({ ...c, viaCompany: true })),
      ],
      companies,
      deals,
      notes,
    }
  })
}
