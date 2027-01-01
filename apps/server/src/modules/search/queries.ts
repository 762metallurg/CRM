// Search may read other modules' tables, read-only.
import { searchForms } from '@nytka/shared'
import { and, type Column, desc, eq, inArray, isNotNull, isNull, notInArray, or, type SQL, sql } from 'drizzle-orm'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import type { Db } from '../../platform/db.ts'
import { company, contact, contactChannel } from '../contacts/schema.ts'
import { deal, stage } from '../deals/schema.ts'
import { activity, note } from '../timeline/schema.ts'
import { allowsTypos, likeContains, usesTrigrams } from './terms.ts'

type Executor = Db | Tx

const contactLimit = 5
const companyLimit = 5
const dealLimit = 5
const noteLimit = 3

const contains = (column: Column, word: string) =>
  or(...searchForms(word).map((form) => sql`${column} like ${likeContains(form)}`)) as SQL

/**
 * The workspace condition of a name search. With statistics that have not caught up with a bulk load, the planner
 * takes a `workspace_id` b-tree and compares every row of the workspace, which is many times slower than asking
 * the trigram index. Casting the column puts those b-trees out of its reach and keeps the same rows.
 */
const inWorkspace = (column: Column, ctx: ServiceContext, words: string[]) =>
  usesTrigrams(words) ? sql`${column}::text = ${ctx.workspaceId}` : eq(column, ctx.workspaceId)

/**
 * Every word must be found, in any order, as a substring or as a near miss.
 * Both `like` and `<%` are served by the trigram index.
 */
function matches(column: Column, words: string[]) {
  return and(
    ...words.map((word) =>
      allowsTypos(word) ? or(contains(column, word), sql`${word} <% ${column}`) : contains(column, word),
    ),
  )
}

/**
 * How well one word is found. A hit is graded as a whole word, then the start of one, then the middle, and only a
 * near miss is measured by trigrams: `word_similarity` on every row that a common word matches takes far longer.
 */
function closeness(column: Column, word: string) {
  const start = `\\m(?:${searchForms(word).map(literal).join('|')})`
  const graded = sql`1 + (${column} ~ ${start})::int * 0.5 + (${column} ~ ${`${start}\\M`})::int`
  return sql`case when ${contains(column, word)} then ${graded} else word_similarity(${word}, ${column}) end`
}

/** The text as a regular expression that matches only itself. */
const literal = (text: string) => text.replace(/[\\^$.|?*+()[\]{}]/g, '\\$&')

/** Exact hits first, then the closest. */
function ranking(column: Column, words: string[]): SQL[] {
  const exact = and(...words.map((word) => contains(column, word)))
  const total = sql.join(
    words.map((word) => closeness(column, word)),
    sql` + `,
  )
  // Search keys start with the name, so this favours names that begin with what was typed.
  const prefix = sql`${column} like ${likeContains(words.join(' ')).slice(1)}`
  return [sql`(${exact}) desc`, sql`(${prefix}) desc`, sql`${total} desc`]
}

const primary = (kind: 'email' | 'phone') =>
  sql<
    string | null
  >`(select ${contactChannel.value} from ${contactChannel} where ${contactChannel.contactId} = ${contact.id}
    and ${contactChannel.kind} = ${kind} and ${contactChannel.isPrimary} limit 1)`

const selectContacts = (db: Executor) =>
  db
    .select({
      id: contact.id,
      name: contact.name,
      companyName: company.name,
      email: primary('email'),
      phone: primary('phone'),
    })
    .from(contact)
    .leftJoin(company, and(eq(company.id, contact.companyId), isNull(company.deletedAt)))

export const contactMatches = (db: Executor, ctx: ServiceContext, words: string[]) =>
  selectContacts(db)
    .where(
      and(inWorkspace(contact.workspaceId, ctx, words), isNull(contact.deletedAt), matches(contact.searchText, words)),
    )
    .orderBy(...ranking(contact.searchText, words), desc(contact.lastActivityAt), contact.id)
    .limit(contactLimit)

/** People of the companies found, to fill the places direct matches left. Served by the company index. */
export function colleagueMatches(db: Executor, ctx: ServiceContext, companyIds: string[], found: string[]) {
  if (companyIds.length === 0 || found.length >= contactLimit) return Promise.resolve([])
  return selectContacts(db)
    .where(
      and(
        eq(contact.workspaceId, ctx.workspaceId),
        isNull(contact.deletedAt),
        inArray(contact.companyId, companyIds),
        found.length ? notInArray(contact.id, found) : undefined,
      ),
    )
    .orderBy(desc(contact.lastActivityAt), contact.id)
    .limit(contactLimit - found.length)
}

export const companyMatches = (db: Executor, ctx: ServiceContext, words: string[]) =>
  db
    .select({ id: company.id, name: company.name, domain: company.domain })
    .from(company)
    .where(
      and(inWorkspace(company.workspaceId, ctx, words), isNull(company.deletedAt), matches(company.searchText, words)),
    )
    .orderBy(...ranking(company.searchText, words), sql`${company.name} collate "uk-x-icu"`, company.id)
    .limit(companyLimit)

export const dealMatches = (db: Executor, ctx: ServiceContext, words: string[]) =>
  db
    .select({
      id: deal.id,
      title: deal.title,
      amount: deal.amount,
      currency: deal.currency,
      status: deal.status,
      // Not a join: the planner would drive the search from the stages instead of the text index.
      stageName: sql<string>`(select ${stage.name} from ${stage} where ${stage.id} = ${deal.stageId})`,
      companyName: company.name,
    })
    .from(deal)
    .leftJoin(company, and(eq(company.id, deal.companyId), isNull(company.deletedAt)))
    .where(and(inWorkspace(deal.workspaceId, ctx, words), isNull(deal.deletedAt), matches(deal.searchText, words)))
    // Open deals before closed ones, then the latest.
    .orderBy(...ranking(deal.searchText, words), sql`${deal.status} <> 'open'`, desc(deal.lastActivityAt), deal.id)
    .limit(dealLimit)

/** The ones `normalizeText` turns into a plain apostrophe. */
const apostrophes = '’ʼ‘`´'

/** Case-insensitive, and any apostrophe matches the one a normalised query carries. */
const noteContains = (word: string) => {
  // Rewriting every note is the slow part, so it happens only when there is an apostrophe to find.
  const text = word.includes("'")
    ? sql`translate(${note.body}, ${apostrophes}, ${"'".repeat(apostrophes.length)})`
    : note.body
  const found = or(...searchForms(word).map((form) => sql`${text} ilike ${likeContains(form)}`))
  if (!word.includes("'")) return found
  // The index holds the body as written, so it is asked for the parts between the apostrophes.
  return and(found, ...word.split("'").map((part) => sql`${note.body} ilike ${likeContains(part)}`))
}

/**
 * Newest notes containing every word, on a record that still exists. The trigram index on note bodies finds the
 * rare words; for common ones the planner reads the timeline from the newest and soon has enough.
 */
export const noteMatches = (db: Executor, ctx: ServiceContext, words: string[]) =>
  db
    .select({
      id: note.id,
      body: note.body,
      contactId: contact.id,
      contactName: contact.name,
      companyId: company.id,
      companyName: company.name,
      dealId: deal.id,
      dealTitle: deal.title,
    })
    .from(activity)
    .innerJoin(note, eq(note.id, activity.noteId))
    .leftJoin(contact, eq(contact.id, activity.contactId))
    .leftJoin(company, eq(company.id, activity.companyId))
    .leftJoin(deal, eq(deal.id, activity.dealId))
    .where(
      and(
        eq(activity.workspaceId, ctx.workspaceId),
        eq(activity.type, 'note'),
        isNull(note.deletedAt),
        // A contact's note also carries the company; it lives and dies with the contact.
        // A deal's note carries its company, which may be none, and lives and dies with the deal.
        or(
          and(isNotNull(activity.dealId), isNull(deal.deletedAt)),
          and(isNull(activity.dealId), isNotNull(activity.contactId), isNull(contact.deletedAt)),
          and(isNull(activity.dealId), isNull(activity.contactId), isNull(company.deletedAt)),
        ),
        ...words.map(noteContains),
      ),
    )
    .orderBy(desc(activity.id))
    .limit(noteLimit)
