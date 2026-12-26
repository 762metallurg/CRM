import type { companyCreateSchema, companyListSchema, companyUpdateSchema } from '@nytka/shared'
import { normalizePhone, normalizeText } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import { decodeCursor, encodeCursor } from '../../platform/cursor.ts'
import { assertMember, user } from '../identity/index.ts'
import { recordActivities } from '../timeline/index.ts'
import { company, contact } from './schema.ts'
import { matchesSearch } from './search-text.ts'

export const companySearchText = (c: { name: string; domain?: string | null; phone?: string | null }) =>
  normalizeText([c.name, c.domain, c.phone && normalizePhone(c.phone)].filter(Boolean).join(' '))

const live = (ctx: ServiceContext) => and(eq(company.workspaceId, ctx.workspaceId), isNull(company.deletedAt))
const byName = sql`${company.name} collate "uk-x-icu"`

const columns = {
  id: company.id,
  name: company.name,
  domain: company.domain,
  phone: company.phone,
  ownerId: company.ownerId,
  ownerName: user.name,
  createdAt: company.createdAt,
  contactCount: sql<number>`(select count(*)::int from ${contact} where ${contact.workspaceId} = ${company.workspaceId}
    and ${contact.companyId} = ${company.id} and ${contact.deletedAt} is null)`,
}

export async function listCompanies(ctx: ServiceContext, input: z.infer<typeof companyListSchema>) {
  const after = input.cursor ? decodeCursor(input.cursor) : null
  const rows = await ctx.db
    .select(columns)
    .from(company)
    .leftJoin(user, eq(user.id, company.ownerId))
    .where(
      and(
        live(ctx),
        matchesSearch(company.searchText, input.q),
        after ? sql`(${byName}, ${company.id}) > (${after[0]} collate "uk-x-icu", ${after[1]})` : undefined,
      ),
    )
    .orderBy(byName, company.id)
    .limit(input.limit + 1)

  const items = rows.slice(0, input.limit)
  const last = items.at(-1)
  return { items, nextCursor: rows.length > input.limit && last ? encodeCursor(last.name, last.id) : null }
}

export async function getCompany(ctx: ServiceContext, id: string) {
  const [row] = await ctx.db
    .select(columns)
    .from(company)
    .leftJoin(user, eq(user.id, company.ownerId))
    .where(and(live(ctx), eq(company.id, id)))
  if (!row) throw new TRPCError({ code: 'NOT_FOUND' })
  return row
}

export async function assertCompany(tx: Tx, ctx: ServiceContext, companyId: string) {
  const [row] = await tx
    .select({ id: company.id })
    .from(company)
    .where(and(live(ctx), eq(company.id, companyId)))
  if (!row) throw new TRPCError({ code: 'BAD_REQUEST', message: 'UNKNOWN_COMPANY' })
}

async function insertCompany(tx: Tx, ctx: ServiceContext, input: z.infer<typeof companyCreateSchema>) {
  // Also the creator, when nobody is named: someone being removed must not be left owning anything.
  const ownerId = input.ownerId ?? ctx.userId
  await assertMember(tx, ctx.workspaceId, ownerId)
  const [row] = await tx
    .insert(company)
    .values({
      ...input,
      workspaceId: ctx.workspaceId,
      ownerId,
      searchText: companySearchText(input),
    })
    .returning({ id: company.id })
  if (!row) throw new Error('company insert returned no row')
  await recordActivities(tx, ctx, [{ type: 'created', companyId: row.id }])
  return row
}

export const createCompany = (ctx: ServiceContext, input: z.infer<typeof companyCreateSchema>) =>
  ctx.db.transaction((tx) => insertCompany(tx, ctx, input))

/** The existing company of that name, ignoring case and apostrophe style, or a new one. */
export async function findOrCreateCompany(tx: Tx, ctx: ServiceContext, name: string) {
  // The search text starts with the name, so this narrows by index; longer names share the prefix.
  const candidates = await tx
    .select({ id: company.id, name: company.name })
    .from(company)
    .where(and(live(ctx), sql`${company.searchText} like ${`${normalizeText(name).replace(/[\\%_]/g, '\\$&')}%`}`))
    .orderBy(company.id)
  const existing = candidates.find((candidate) => normalizeText(candidate.name) === normalizeText(name))
  if (existing) return existing.id
  return (await insertCompany(tx, ctx, { name })).id
}

export async function updateCompany(ctx: ServiceContext, { id, ...changes }: z.infer<typeof companyUpdateSchema>) {
  await ctx.db.transaction(async (tx) => {
    // The membership before the row, the order a removal takes them in.
    if (changes.ownerId) await assertMember(tx, ctx.workspaceId, changes.ownerId)
    const [current] = await tx
      .select({ name: company.name, domain: company.domain, phone: company.phone })
      .from(company)
      .where(and(live(ctx), eq(company.id, id)))
      .for('update')
    if (!current) throw new TRPCError({ code: 'NOT_FOUND' })
    await tx
      .update(company)
      .set({ ...changes, searchText: companySearchText({ ...current, ...changes }), updatedAt: new Date() })
      .where(and(live(ctx), eq(company.id, id)))
  })
}

export async function setCompaniesDeleted(ctx: ServiceContext, ids: string[], deleted: boolean) {
  await ctx.db
    .update(company)
    .set({ deletedAt: deleted ? new Date() : null, updatedAt: new Date() })
    .where(and(eq(company.workspaceId, ctx.workspaceId), inArray(company.id, ids)))
}
