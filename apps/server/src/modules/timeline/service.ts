import type { RecordRef } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { and, desc, eq, isNull, lt, or } from 'drizzle-orm'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import { decodeCursor, encodeCursor } from '../../platform/cursor.ts'
// Read-only joins: which contact an entry is about. Contacts calls into this module, so it cannot call back.
import { contact } from '../contacts/schema.ts'
import { user } from '../identity/index.ts'
import { activity, note } from './schema.ts'

export interface NewActivity {
  type: (typeof activity.$inferInsert)['type']
  contactId?: string | null
  companyId?: string | null
  noteId?: string
  /** Now when not set. Only seed data is backdated: the timeline orders by id, so insert oldest first. */
  occurredAt?: Date
  data?: Record<string, unknown>
}

/** Call inside the transaction that makes the change. */
export async function recordActivities(tx: Tx, ctx: ServiceContext, entries: NewActivity[]) {
  if (entries.length === 0) return
  await tx.insert(activity).values(entries.map((e) => ({ ...e, workspaceId: ctx.workspaceId, actorId: ctx.userId })))
}

export async function insertNote(tx: Tx, ctx: ServiceContext, body: string) {
  const [row] = await tx
    .insert(note)
    .values({ workspaceId: ctx.workspaceId, authorId: ctx.userId, body })
    .returning({ id: note.id })
  if (!row) throw new Error('note insert returned no row')
  return row.id
}

/** Many notes in one statement, returning their ids in the same order. */
export async function insertNotes(tx: Tx, ctx: ServiceContext, notes: { id: string; body: string; createdAt: Date }[]) {
  if (notes.length === 0) return
  await tx
    .insert(note)
    .values(notes.map((n) => ({ ...n, updatedAt: n.createdAt, workspaceId: ctx.workspaceId, authorId: ctx.userId })))
}

/** Newest first. Ids are UUIDv7, so they order by time and serve as the cursor. */
export async function listTimeline(ctx: ServiceContext, record: RecordRef, cursor: string | null, limit: number) {
  const target =
    'contactId' in record ? eq(activity.contactId, record.contactId) : eq(activity.companyId, record.companyId)
  const rows = await ctx.db
    .select({
      id: activity.id,
      type: activity.type,
      occurredAt: activity.occurredAt,
      data: activity.data,
      actorName: user.name,
      authorId: note.authorId,
      contactId: activity.contactId,
      contactName: contact.name,
      noteId: note.id,
      noteBody: note.body,
    })
    .from(activity)
    .leftJoin(user, eq(user.id, activity.actorId))
    .leftJoin(note, eq(note.id, activity.noteId))
    .leftJoin(contact, eq(contact.id, activity.contactId))
    .where(
      and(
        eq(activity.workspaceId, ctx.workspaceId),
        target,
        // A deleted note leaves the timeline with it.
        or(isNull(activity.noteId), isNull(note.deletedAt)),
        // So do the notes about a deleted contact, from the company's timeline too.
        or(isNull(activity.noteId), isNull(contact.deletedAt)),
        cursor ? lt(activity.id, decodeCursor(cursor)[1]) : undefined,
      ),
    )
    .orderBy(desc(activity.id))
    .limit(limit + 1)

  const items = rows.slice(0, limit)
  const last = items.at(-1)
  return { items, nextCursor: rows.length > limit && last ? encodeCursor('', last.id) : null }
}

/** To anyone who may not change the note, it is not found. */
async function changeNote(
  ctx: ServiceContext,
  id: string,
  values: Partial<typeof note.$inferInsert>,
  byAnyone = false,
) {
  const rows = await ctx.db
    .update(note)
    .set({ ...values, updatedAt: new Date() })
    .where(
      and(eq(note.workspaceId, ctx.workspaceId), byAnyone ? undefined : eq(note.authorId, ctx.userId), eq(note.id, id)),
    )
    .returning({ id: note.id })
  if (rows.length === 0) throw new TRPCError({ code: 'NOT_FOUND' })
}

/** Only the author may rewrite a note. */
export const updateNote = (ctx: ServiceContext, id: string, body: string) => changeNote(ctx, id, { body })

/** The author deletes and restores their note; a workspace owner can do that with anyone's. */
export const setNoteDeleted = (ctx: ServiceContext, id: string, deleted: boolean, asOwner: boolean) =>
  changeNote(ctx, id, { deletedAt: deleted ? new Date() : null }, asOwner)
