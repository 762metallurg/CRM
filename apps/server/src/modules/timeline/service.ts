import type { TimelineRecord } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { and, desc, eq, inArray, isNull, lt, or, type SQL, sql } from 'drizzle-orm'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import { decodeCursor, encodeCursor } from '../../platform/cursor.ts'
// Read-only joins: which contact or deal an entry is about. Those modules call into this one, so it cannot call back.
import { calendarEvent, testPrefix } from '../calendar/schema.ts'
import { meetingShared } from '../calendar/visibility.ts'
import { contact } from '../contacts/schema.ts'
import { deal } from '../deals/schema.ts'
import { user } from '../identity/index.ts'
import { conversation, message } from '../messaging/schema.ts'
import { threadShared } from '../messaging/visibility.ts'
import { activity, note } from './schema.ts'

export interface NewActivity {
  type: (typeof activity.$inferInsert)['type']
  contactId?: string | null
  companyId?: string | null
  dealId?: string | null
  taskId?: string
  messageId?: string
  noteId?: string
  /** Now when not set. Only seed data is backdated: the timeline orders by id, so insert oldest first. */
  occurredAt?: Date
  data?: Record<string, unknown>
}

/** Call inside the transaction that makes the change. */
export async function recordActivities(tx: Tx, ctx: ServiceContext, entries: NewActivity[]) {
  if (entries.length === 0) return
  const { workspaceId, userId, automation } = ctx
  await tx.insert(activity).values(
    entries.map((e) => ({
      ...e,
      workspaceId,
      // Nobody did what a rule did.
      actorId: automation ? null : userId,
      ...(automation && { data: { ...e.data, automation } }),
    })),
  )
}

/** The timeline orders by id, which for something that happened earlier has to be of that time. */
const backdated = (at: Date) => ({
  id: sql`uuidv7(${at.toISOString()}::timestamptz - clock_timestamp())`,
  occurredAt: at,
})

/** A chat message on the timeline. Nobody in the workspace did it when it came in, so the actor is given. */
export async function recordMessage(
  tx: Tx,
  entry: {
    workspaceId: string
    actorId: string | null
    messageId: string
    contactId: string | null
    companyId: string | null
    /** When it was sent, for mail copied later: the timeline orders by id, which then has to be of that time. */
    at?: Date
  },
) {
  const { at, ...values } = entry
  await tx.insert(activity).values({
    ...values,
    type: 'message',
    ...(at && backdated(at)),
  })
}

/** A synced meeting with a contact. Safe to repeat: the contact gets one entry for it. */
export async function recordMeeting(
  tx: Tx,
  entry: {
    workspaceId: string
    calendarEventId: string
    contactId: string
    companyId: string | null
    /** When it was, for a past meeting copied later: it goes there on the timeline, as old mail does. */
    at?: Date
  },
) {
  const { at, ...values } = entry
  await tx
    .insert(activity)
    .values({ ...values, type: 'meeting', actorId: null, ...(at && backdated(at)) })
    .onConflictDoNothing()
}

/** The meeting turned out not to be with this contact. */
export async function removeMeeting(
  tx: Tx,
  entry: { workspaceId: string; calendarEventId: string; contactId: string },
) {
  await tx
    .delete(activity)
    .where(
      and(
        eq(activity.workspaceId, entry.workspaceId),
        eq(activity.calendarEventId, entry.calendarEventId),
        eq(activity.contactId, entry.contactId),
      ),
    )
}

/** Moves a chat's messages to another contact's timeline, or to nobody's. */
export async function relinkMessages(
  tx: Tx,
  ctx: ServiceContext,
  messageIds: SQL,
  contactId: string | null,
  companyId: string | null,
) {
  await tx
    .update(activity)
    .set({ contactId, companyId })
    .where(and(eq(activity.workspaceId, ctx.workspaceId), inArray(activity.messageId, messageIds)))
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

/** Removes what a finished task put on the timeline, when it is reopened. */
export async function removeTaskActivities(tx: Tx, ctx: ServiceContext, taskId: string) {
  await tx.delete(activity).where(and(eq(activity.workspaceId, ctx.workspaceId), eq(activity.taskId, taskId)))
}

/** Newest first. Ids are UUIDv7, so they order by time and serve as the cursor. */
export async function listTimeline(ctx: ServiceContext, record: TimelineRecord, cursor: string | null, limit: number) {
  const target =
    'contactId' in record
      ? eq(activity.contactId, record.contactId)
      : 'companyId' in record
        ? eq(activity.companyId, record.companyId)
        : eq(activity.dealId, record.dealId)
  // Each contact at a meeting has an entry for it: a company's timeline shows one of them, naming them all.
  const onCompany = 'companyId' in record
  const sameMeeting = sql`from ${activity} as other
    inner join ${contact} as person on person.id = other.contact_id and person.deleted_at is null
    where other.workspace_id = ${activity.workspaceId} and other.company_id = ${activity.companyId}
      and other.calendar_event_id = ${activity.calendarEventId}`
  const rows = await ctx.db
    .select({
      id: activity.id,
      type: activity.type,
      occurredAt: activity.occurredAt,
      data: activity.data,
      actorName: user.name,
      authorId: note.authorId,
      contactId: activity.contactId,
      contactName: onCompany
        ? sql<string | null>`case when ${activity.calendarEventId} is null then ${contact.name}
            else (select string_agg(person.name, ', ' order by person.name, person.id) ${sameMeeting}) end`
        : contact.name,
      dealId: activity.dealId,
      dealTitle: deal.title,
      noteId: note.id,
      messageBody: message.body,
      messageKind: message.kind,
      messageDirection: message.direction,
      conversationId: message.conversationId,
      messageSubject: message.subject,
      meetingTitle: calendarEvent.title,
      meetingStartsAt: calendarEvent.startsAt,
      meetingEndsAt: calendarEvent.endsAt,
      meetingAllDay: calendarEvent.allDay,
      meetingTest: sql<boolean | null>`starts_with(${calendarEvent.externalId}, ${testPrefix})`,
      noteBody: note.body,
    })
    .from(activity)
    .leftJoin(user, eq(user.id, activity.actorId))
    .leftJoin(note, eq(note.id, activity.noteId))
    .leftJoin(contact, eq(contact.id, activity.contactId))
    .leftJoin(deal, eq(deal.id, activity.dealId))
    .leftJoin(message, eq(message.id, activity.messageId))
    .leftJoin(calendarEvent, eq(calendarEvent.id, activity.calendarEventId))
    .where(
      and(
        eq(activity.workspaceId, ctx.workspaceId),
        target,
        // A member is not shown the mail and meetings they could not open elsewhere.
        ...(ctx.role === 'owner'
          ? []
          : [
              or(
                isNull(activity.messageId),
                sql`exists (select 1 from ${conversation} where ${conversation.id} = ${message.conversationId}
                  and ${threadShared(ctx)})`,
              ),
              or(isNull(activity.calendarEventId), meetingShared(ctx)),
            ]),
        // A deleted note leaves the timeline with it.
        or(isNull(activity.noteId), isNull(note.deletedAt)),
        // So do the notes about a deleted contact, from the company's timeline too.
        or(
          and(isNull(activity.noteId), isNull(activity.messageId), isNull(activity.calendarEventId)),
          isNull(contact.deletedAt),
        ),
        // A deleted deal takes its entries off the company and contact timelines.
        or(isNull(activity.dealId), isNull(deal.deletedAt)),
        onCompany
          ? or(
              isNull(activity.calendarEventId),
              sql`not exists (select 1 ${sameMeeting} and other.id > ${activity.id})`,
            )
          : undefined,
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
