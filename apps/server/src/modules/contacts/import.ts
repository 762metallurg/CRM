import type { ImportDropReason, ImportRow, ImportSkipReason } from '@nytka/shared'
import { isEmail, isPhone, isTelegram, normalizeText } from '@nytka/shared'
import { and, eq, inArray, isNull, or, sql } from 'drizzle-orm'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import { assertMember } from '../identity/index.ts'
import { insertNotes, recordActivities } from '../timeline/index.ts'
import { type ChannelInput, channelRows, contactSearchText, normalizeChannel } from './channels.ts'
import { companySearchText } from './companies.ts'
import { company, contact, contactChannel } from './schema.ts'

const maxLength = 200
const maxNoteLength = 10_000

interface Dropped {
  reason: ImportDropReason
  values: string[]
}

interface Candidate {
  index: number
  name: string
  company: string
  channels: ChannelInput[]
  /** Email and phone channels as `kind:normalized`, for duplicate detection. */
  keys: string[]
  note: string
  /** Values that are not an address or number, so the contact is created without them. */
  dropped: Dropped[]
}

/** The row as a contact to create, or why it cannot be one. */
function readRow(row: ImportRow, index: number): Candidate | ImportSkipReason {
  const clean = (value: string | undefined) => (value ?? '').replace(/\s+/g, ' ').trim()
  const list = (values: string[] | undefined) => (values ?? []).map(clean).filter(Boolean)
  const name = clean(row.name)
  const companyName = clean(row.company)
  const emails = list(row.emails)
  const phones = list(row.phones)
  const telegram = clean(row.telegram)

  const note = (row.note ?? '').replace(/\r\n?/g, '\n').trim()

  if (!name) return 'noName'
  if ([name, companyName].some((value) => value.length > maxLength)) return 'tooLong'
  if (note.length > maxNoteLength) return 'noteTooLong'

  const dropped: Candidate['dropped'] = []
  const usable = (values: string[], reason: ImportDropReason, valid: (value: string) => boolean) => {
    const ok = (value: string) => value.length <= maxLength && valid(value)
    const bad = values.filter((value) => !ok(value))
    if (bad.length) dropped.push({ reason, values: bad })
    return values.filter(ok)
  }
  const goodEmails = usable(emails, 'invalidEmail', isEmail)
  const goodPhones = usable(phones, 'invalidPhone', isPhone)
  const [goodTelegram] = usable(telegram ? [telegram] : [], 'invalidTelegram', isTelegram)

  const channels: ChannelInput[] = []
  const keys = new Set<string>()
  const add = (channel: ChannelInput) => {
    const key = `${channel.kind}:${normalizeChannel(channel)}`
    if (keys.has(key)) return
    keys.add(key)
    channels.push(channel)
  }
  for (const value of goodEmails) add({ kind: 'email', value })
  for (const value of goodPhones) add({ kind: 'phone', value })
  if (goodTelegram) add({ kind: 'telegram', value: goodTelegram })

  return {
    index,
    name,
    company: companyName,
    channels,
    keys: [...keys].filter((k) => !k.startsWith('telegram:')),
    note,
    dropped,
  }
}

/** The `kind:normalized` keys already used by a live contact of this workspace. */
async function takenKeys(tx: Tx, ctx: ServiceContext, keys: string[]) {
  const matching = (kind: 'email' | 'phone') => {
    const values = keys.filter((k) => k.startsWith(`${kind}:`)).map((k) => k.slice(kind.length + 1))
    return values.length ? and(eq(contactChannel.kind, kind), inArray(contactChannel.normalized, values)) : undefined
  }
  const matches = or(matching('email'), matching('phone'))
  if (!matches) return new Set<string>()
  const rows = await tx
    .select({ kind: contactChannel.kind, normalized: contactChannel.normalized })
    .from(contactChannel)
    .innerJoin(contact, eq(contact.id, contactChannel.contactId))
    .where(and(eq(contactChannel.workspaceId, ctx.workspaceId), isNull(contact.deletedAt), matches))
  return new Set(rows.map((r) => `${r.kind}:${r.normalized}`))
}

/**
 * Ids made up front, so that rows referring to each other can be inserted in one statement each.
 * The database makes them, in ascending order, so they follow the order of the input.
 */
export async function newIds(tx: Tx, count: number) {
  const result = await tx.execute<{ id: string }>(sql`select uuidv7() as id from generate_series(1, ${count}::int)`)
  return result.rows.map((row) => row.id)
}

/** Ids of the companies with these names, keyed by normalised name. Missing ones are created. */
export async function findOrCreateCompanies(tx: Tx, ctx: ServiceContext, names: string[]) {
  const wanted = new Map<string, string>()
  for (const name of names) {
    const key = normalizeText(name)
    if (key && !wanted.has(key)) wanted.set(key, name)
  }
  const ids = new Map<string, string>()
  const created: string[] = []
  if (wanted.size === 0) return { ids, created }

  // Names are compared the way the app normalises them, which SQL cannot do, so read them all once per batch.
  const existing = await tx
    .select({ id: company.id, name: company.name })
    .from(company)
    .where(and(eq(company.workspaceId, ctx.workspaceId), isNull(company.deletedAt)))
    .orderBy(company.id)
  for (const row of existing) {
    const key = normalizeText(row.name)
    if (wanted.has(key) && !ids.has(key)) ids.set(key, row.id)
  }

  const missing = [...wanted].filter(([key]) => !ids.has(key))
  if (missing.length) {
    const newCompanyIds = await newIds(tx, missing.length)
    await tx.insert(company).values(
      missing.map(([key, name], i) => {
        const id = newCompanyIds[i] as string
        ids.set(key, id)
        created.push(id)
        return { id, name, workspaceId: ctx.workspaceId, ownerId: ctx.userId, searchText: companySearchText({ name }) }
      }),
    )
  }
  return { ids, created }
}

/** Puts each row's comment on its new contact's timeline. */
async function addNotes(
  tx: Tx,
  ctx: ServiceContext,
  rows: { body: string; contactId: string; companyId: string | null }[],
) {
  const ids = await newIds(tx, rows.length)
  const createdAt = new Date()
  const notes = rows.map((row, i) => ({ ...row, id: ids[i] as string }))
  await insertNotes(
    tx,
    ctx,
    notes.map(({ id, body }) => ({ id, body, createdAt })),
  )
  await recordActivities(
    tx,
    ctx,
    notes.map(({ id, contactId, companyId }) => ({ type: 'note' as const, noteId: id, contactId, companyId })),
  )
}

/**
 * Creates one batch of contacts in one transaction. A row is skipped when it is not a valid contact or when
 * its email or phone already belongs to a contact, including an earlier row. An email or phone that is not one
 * is left out and reported in `dropped`. `index` is the row's place in the batch.
 */
export async function importContacts(ctx: ServiceContext, rows: ImportRow[]) {
  const skipped: { index: number; reason: ImportSkipReason }[] = []
  const candidates: Candidate[] = []
  rows.forEach((row, index) => {
    const read = readRow(row, index)
    if (typeof read === 'string') skipped.push({ index, reason: read })
    else candidates.push(read)
  })

  const dropped: { index: number; problems: Dropped[] }[] = []
  const imported = await ctx.db.transaction(async (tx) => {
    // One import at a time per workspace, or two could both pass the duplicate check.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`import:${ctx.workspaceId}`}, 0))`)

    const taken = await takenKeys(
      tx,
      ctx,
      candidates.flatMap((c) => c.keys),
    )
    const accepted = candidates.filter((candidate) => {
      const match = candidate.keys.find((key) => taken.has(key))
      if (match) {
        const reason = match.startsWith('email:') ? 'duplicateEmail' : 'duplicatePhone'
        skipped.push({ index: candidate.index, reason })
        return false
      }
      for (const key of candidate.keys) taken.add(key)
      return true
    })
    for (const { index, dropped: problems } of accepted) if (problems.length) dropped.push({ index, problems })
    if (accepted.length === 0) return 0

    await assertMember(tx, ctx.workspaceId, ctx.userId)
    const companies = await findOrCreateCompanies(
      tx,
      ctx,
      accepted.map((c) => c.company),
    )
    const ids = await newIds(tx, accepted.length)
    const contacts = accepted.map((candidate, i) => ({
      id: ids[i] as string,
      workspaceId: ctx.workspaceId,
      name: candidate.name,
      companyId: companies.ids.get(normalizeText(candidate.company)) ?? null,
      ownerId: ctx.userId,
      searchText: contactSearchText(candidate.name, candidate.channels),
    }))
    await tx.insert(contact).values(contacts)

    const channels = accepted.flatMap((c, i) =>
      channelRows(ctx.workspaceId, ids[i] as string, c.channels, ctx.role === 'owner'),
    )
    if (channels.length) await tx.insert(contactChannel).values(channels)

    await recordActivities(tx, ctx, [
      ...companies.created.map((companyId) => ({ type: 'imported' as const, companyId })),
      ...contacts.map((c) => ({ type: 'imported' as const, contactId: c.id, companyId: c.companyId })),
    ])
    await addNotes(
      tx,
      ctx,
      contacts.flatMap((c, i) => {
        const body = accepted[i]?.note
        return body ? [{ body, contactId: c.id, companyId: c.companyId }] : []
      }),
    )
    return contacts.length
  })

  return { imported, skipped: skipped.sort((a, b) => a.index - b.index), dropped }
}
