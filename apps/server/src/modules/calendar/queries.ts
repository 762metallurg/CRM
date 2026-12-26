import { and, asc, eq, gt, inArray, isNull, lt, sql } from 'drizzle-orm'
import type { ServiceContext } from '../../platform/context.ts'
// A read-only join, for the names of the people a meeting is with.
import { contact } from '../contacts/schema.ts'
import { notEnded } from './ended.ts'
import { calendarEvent, calendarEventContact, testPrefix } from './schema.ts'

const day = 86_400_000
/** More than a screen of days can show. */
const maxListed = 1000
const upcomingShown = 5

/**
 * What a member sees of the copied calendar: meetings with a contact as guest. The others are the owner's own
 * appointments.
 */
const visibleTo = (ctx: ServiceContext) =>
  ctx.role === 'owner'
    ? undefined
    : sql`exists (select 1 from ${calendarEventContact}
        inner join ${contact} on ${contact.id} = ${calendarEventContact.contactId} and ${contact.deletedAt} is null
        where ${calendarEventContact.workspaceId} = ${ctx.workspaceId}
          and ${calendarEventContact.eventId} = ${calendarEvent.id})`

const columns = {
  id: calendarEvent.id,
  title: calendarEvent.title,
  location: calendarEvent.location,
  url: calendarEvent.url,
  meetingUrl: calendarEvent.meetingUrl,
  startsAt: calendarEvent.startsAt,
  endsAt: calendarEvent.endsAt,
  allDay: calendarEvent.allDay,
  test: sql<boolean>`starts_with(${calendarEvent.externalId}, ${testPrefix})`,
}

async function withContacts<Row extends { id: string }>(ctx: ServiceContext, rows: Row[]) {
  const links = rows.length
    ? await ctx.db
        .select({ eventId: calendarEventContact.eventId, id: contact.id, name: contact.name })
        .from(calendarEventContact)
        .innerJoin(contact, eq(contact.id, calendarEventContact.contactId))
        .where(
          and(
            eq(calendarEventContact.workspaceId, ctx.workspaceId),
            inArray(
              calendarEventContact.eventId,
              rows.map((row) => row.id),
            ),
            isNull(contact.deletedAt),
          ),
        )
        .orderBy(asc(contact.name), asc(contact.id))
    : []
  return rows.map((row) => ({
    ...row,
    contacts: links.filter((link) => link.eventId === row.id).map(({ id, name }) => ({ id, name })),
  }))
}

/**
 * The range is widened by a day each way, as days begin at a different moment in every zone: the screen places
 * each meeting on its own days.
 */
export async function listMeetings(ctx: ServiceContext, { from, to }: { from: string; to: string }) {
  const rows = await ctx.db
    .select(columns)
    .from(calendarEvent)
    .where(
      and(
        eq(calendarEvent.workspaceId, ctx.workspaceId),
        visibleTo(ctx),
        lt(calendarEvent.startsAt, new Date(Date.parse(`${to}T00:00:00Z`) + 2 * day)),
        gt(calendarEvent.endsAt, new Date(Date.parse(`${from}T00:00:00Z`) - day)),
      ),
    )
    .orderBy(asc(calendarEvent.startsAt), asc(calendarEvent.id))
    .limit(maxListed)
  return withContacts(ctx, rows)
}

/** What has not ended yet with one contact, the soonest first. */
export async function upcomingMeetings(ctx: ServiceContext, contactId: string, now = new Date()) {
  const rows = await ctx.db
    .select(columns)
    .from(calendarEventContact)
    .innerJoin(calendarEvent, eq(calendarEvent.id, calendarEventContact.eventId))
    .where(
      and(
        eq(calendarEventContact.workspaceId, ctx.workspaceId),
        eq(calendarEventContact.contactId, contactId),
        notEnded(now),
        visibleTo(ctx),
      ),
    )
    .orderBy(asc(calendarEvent.startsAt), asc(calendarEvent.id))
    .limit(upcomingShown)
  return withContacts(ctx, rows)
}
