import type { contactCreateSchema, contactListSchema, contactUpdateSchema, RecordRef } from '@nytka/shared'
import { normalizeEmail, normalizePhone } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { and, eq, gte, inArray, isNull, ne, or, type SQL, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import { decodeCursor, encodeCursor } from '../../platform/cursor.ts'
import { assertMember, user } from '../identity/index.ts'
import { insertNote, recordActivities } from '../timeline/index.ts'
import { channelRows, channelsOf, contactSearchText, normalizeChannel } from './channels.ts'
import { assertCompany, findOrCreateCompany } from './companies.ts'
import { company, contact, contactChannel } from './schema.ts'
import { matchesSearch } from './search-text.ts'

const live = (ctx: ServiceContext) => and(eq(contact.workspaceId, ctx.workspaceId), isNull(contact.deletedAt))
const byName = sql`${contact.name} collate "uk-x-icu"`

const primary = (kind: 'email' | 'phone' | 'telegram') =>
  sql<
    string | null
  >`(select ${contactChannel.value} from ${contactChannel} where ${contactChannel.contactId} = ${contact.id}
    and ${contactChannel.kind} = ${kind} and ${contactChannel.isPrimary} limit 1)`

const columns = {
  id: contact.id,
  name: contact.name,
  companyId: company.id,
  companyName: company.name,
  ownerId: contact.ownerId,
  ownerName: user.name,
  lastActivityAt: contact.lastActivityAt,
  createdAt: contact.createdAt,
  email: primary('email'),
  phone: primary('phone'),
}

const selectContacts = (ctx: ServiceContext) =>
  ctx.db
    .select(columns)
    .from(contact)
    .leftJoin(company, and(eq(company.id, contact.companyId), isNull(company.deletedAt)))
    .leftJoin(user, eq(user.id, contact.ownerId))

// Timestamps go into cursors as text: a JavaScript Date would drop the microseconds and skip rows.
const sorts = {
  name: {
    order: [byName, contact.id],
    value: sql<string>`${contact.name}`,
    after: (v: string, id: string) => sql`(${byName}, ${contact.id}) > (${v} collate "uk-x-icu", ${id})`,
  },
  recent: {
    order: [sql`${contact.lastActivityAt} desc`, sql`${contact.id} desc`],
    value: sql<string>`${contact.lastActivityAt}::text`,
    after: (v: string, id: string) => sql`(${contact.lastActivityAt}, ${contact.id}) < (${v}::timestamptz, ${id})`,
  },
  created: {
    order: [sql`${contact.id} desc`],
    value: sql<string>`''`,
    after: (_: string, id: string) => sql`${contact.id} < ${id}`,
  },
}

export function contactFilters(
  ctx: ServiceContext,
  input: Partial<z.infer<typeof contactListSchema>>,
): SQL | undefined {
  const since = input.activeWithinDays ? new Date(Date.now() - input.activeWithinDays * 86_400_000) : null
  return and(
    live(ctx),
    matchesSearch(contact.searchText, input.q),
    input.ownerIds?.length ? inArray(contact.ownerId, input.ownerIds) : undefined,
    input.companyId ? eq(contact.companyId, input.companyId) : undefined,
    since ? gte(contact.lastActivityAt, since) : undefined,
  )
}

export async function listContacts(ctx: ServiceContext, input: z.infer<typeof contactListSchema>) {
  const sort = sorts[input.sort]
  const after = input.cursor ? decodeCursor(input.cursor) : null
  const rows = await ctx.db
    .select({ ...columns, sortValue: sort.value })
    .from(contact)
    .leftJoin(company, and(eq(company.id, contact.companyId), isNull(company.deletedAt)))
    .leftJoin(user, eq(user.id, contact.ownerId))
    .where(and(contactFilters(ctx, input), after ? sort.after(...after) : undefined))
    .orderBy(...sort.order)
    .limit(input.limit + 1)

  const page = rows.slice(0, input.limit)
  const last = page.at(-1)
  return {
    items: page.map(({ sortValue: _, ...item }) => item),
    nextCursor: rows.length > input.limit && last ? encodeCursor(last.sortValue, last.id) : null,
  }
}

export async function countContacts(ctx: ServiceContext, input: Partial<z.infer<typeof contactListSchema>>) {
  const [row] = await ctx.db
    .select({ count: sql<number>`count(*)::int` })
    .from(contact)
    .where(contactFilters(ctx, input))
  return row?.count ?? 0
}

export async function getContact(ctx: ServiceContext, id: string) {
  const [row] = await selectContacts(ctx).where(and(live(ctx), eq(contact.id, id)))
  if (!row) throw new TRPCError({ code: 'NOT_FOUND' })
  return { ...row, channels: await channelsOf(ctx.db, ctx, id) }
}

export const createContact = (ctx: ServiceContext, input: z.infer<typeof contactCreateSchema>) =>
  ctx.db.transaction((tx) => insertContact(tx, ctx, input))

export async function insertContact(tx: Tx, ctx: ServiceContext, input: z.infer<typeof contactCreateSchema>) {
  // Also the creator, when nobody is named: someone being removed must not be left owning anything.
  const ownerId = input.ownerId ?? ctx.userId
  await assertMember(tx, ctx.workspaceId, ownerId)
  if (input.companyId) await assertCompany(tx, ctx, input.companyId)
  const companyId =
    input.companyId ?? (input.companyName ? await findOrCreateCompany(tx, ctx, input.companyName) : null)

  const [row] = await tx
    .insert(contact)
    .values({
      workspaceId: ctx.workspaceId,
      name: input.name,
      companyId,
      ownerId,
      searchText: contactSearchText(input.name, input.channels),
    })
    .returning({ id: contact.id })
  if (!row) throw new Error('contact insert returned no row')
  if (input.channels.length)
    await tx.insert(contactChannel).values(channelRows(ctx.workspaceId, row.id, input.channels, ctx.role === 'owner'))
  await recordActivities(tx, ctx, [{ type: 'created', contactId: row.id, companyId }])
  return row
}

export async function updateContact(ctx: ServiceContext, input: z.infer<typeof contactUpdateSchema>) {
  const { id, companyName, ...changes } = input
  await ctx.db.transaction(async (tx) => {
    // Memberships before rows, the order a removal takes them in, or the two can deadlock.
    if (changes.ownerId) await assertMember(tx, ctx.workspaceId, changes.ownerId)
    // A company may be made below, and is owned by whoever is editing.
    if (companyName) await assertMember(tx, ctx.workspaceId, ctx.userId)
    const [current] = await tx
      .select({ name: contact.name })
      .from(contact)
      .where(and(live(ctx), eq(contact.id, id)))
      .for('update')
    if (!current) throw new TRPCError({ code: 'NOT_FOUND' })
    if (changes.companyId) await assertCompany(tx, ctx, changes.companyId)
    if (companyName !== undefined)
      changes.companyId = companyName ? await findOrCreateCompany(tx, ctx, companyName) : null

    const channels = await channelsOf(tx, ctx, id)
    await tx
      .update(contact)
      .set({ ...changes, searchText: contactSearchText(changes.name ?? current.name, channels), updatedAt: new Date() })
      .where(and(live(ctx), eq(contact.id, id)))
  })
}

export async function setContactsDeleted(ctx: ServiceContext, ids: string[], deleted: boolean) {
  const owner = ctx.role === 'owner'
  await ctx.db
    .update(contact)
    .set({ deletedAt: deleted ? new Date() : null, deletedByOwner: deleted && owner, updatedAt: new Date() })
    .where(
      and(
        eq(contact.workspaceId, ctx.workspaceId),
        inArray(contact.id, ids),
        // Deleting again must not take the mark off what the owner deleted.
        deleted ? isNull(contact.deletedAt) : owner ? undefined : eq(contact.deletedByOwner, false),
      ),
    )
}

export async function assignContacts(ctx: ServiceContext, ids: string[], ownerId: string | null) {
  await ctx.db.transaction(async (tx) => {
    if (ownerId) await assertMember(tx, ctx.workspaceId, ownerId)
    await tx
      .update(contact)
      .set({ ownerId, updatedAt: new Date() })
      .where(and(live(ctx), inArray(contact.id, ids)))
  })
}

/** Contacts already using this email or phone. */
export async function findDuplicates(
  ctx: ServiceContext,
  input: { email?: string; phone?: string; excludeId?: string },
) {
  const email = input.email ? normalizeEmail(input.email) : ''
  const phone = input.phone ? normalizePhone(input.phone) : ''
  const matches = or(
    email ? and(eq(contactChannel.kind, 'email'), eq(contactChannel.normalized, email)) : undefined,
    phone ? and(eq(contactChannel.kind, 'phone'), eq(contactChannel.normalized, phone)) : undefined,
  )
  if (!matches) return []
  return ctx.db
    .selectDistinct({ id: contact.id, name: contact.name })
    .from(contactChannel)
    .innerJoin(contact, eq(contact.id, contactChannel.contactId))
    .where(
      and(
        eq(contactChannel.workspaceId, ctx.workspaceId),
        live(ctx),
        matches,
        input.excludeId ? ne(contact.id, input.excludeId) : undefined,
      ),
    )
    .limit(5)
}

/** Marks a contact as just active and returns its company. Not found unless it is a live one of this workspace. */
export async function markContactActive(tx: Tx, workspaceId: string, id: string) {
  const [row] = await tx
    .update(contact)
    .set({ lastActivityAt: new Date() })
    .where(and(eq(contact.workspaceId, workspaceId), eq(contact.id, id), isNull(contact.deletedAt)))
    .returning({ id: contact.id, companyId: contact.companyId })
  return row
}

export async function touchContact(tx: Tx, ctx: ServiceContext, id: string) {
  const row = await markContactActive(tx, ctx.workspaceId, id)
  if (!row) throw new TRPCError({ code: 'NOT_FOUND' })
  return row
}

/** The live contact with this Telegram handle, if exactly one has it, and whether anybody at all has it. */
export async function findByTelegram(tx: Tx, workspaceId: string, username: string) {
  const rows = await tx
    .selectDistinct({ id: contact.id, companyId: contact.companyId })
    .from(contactChannel)
    .innerJoin(contact, eq(contact.id, contactChannel.contactId))
    .where(
      and(
        eq(contactChannel.workspaceId, workspaceId),
        eq(contactChannel.kind, 'telegram'),
        eq(contactChannel.normalized, normalizeChannel({ kind: 'telegram', value: username })),
        isNull(contact.deletedAt),
      ),
    )
    .limit(2)
  return { match: rows.length === 1 ? rows[0] : undefined, known: rows.length > 0 }
}

/** Adds a note to a contact or company and puts it on the timeline. */
export async function addNote(ctx: ServiceContext, record: RecordRef, body: string) {
  await ctx.db.transaction(async (tx) => {
    let contactId: string | null = null
    let companyId: string | null = null
    if ('contactId' in record) {
      const row = await touchContact(tx, ctx, record.contactId)
      contactId = row.id
      companyId = row.companyId
    } else {
      await assertCompany(tx, ctx, record.companyId)
      companyId = record.companyId
    }
    const noteId = await insertNote(tx, ctx, body)
    await recordActivities(tx, ctx, [{ type: 'note', contactId, companyId, noteId }])
  })
}
