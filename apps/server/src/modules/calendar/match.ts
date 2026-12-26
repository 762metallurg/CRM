import { and, asc, eq } from 'drizzle-orm'
import type { Tx } from '../../platform/context.ts'
import { listEmailAddresses, listLiveContactIds } from '../contacts/index.ts'
import { recordMeeting, removeMeeting } from '../timeline/index.ts'
import { calendarEvent, calendarEventContact } from './schema.ts'

/**
 * Says which contacts each meeting of an account is with, by the addresses saved now, so that a contact or an
 * address added later is found on the next run. Each new match goes on that contact's timeline.
 */
export async function matchMeetings(tx: Tx, account: { id: string; workspaceId: string; email: string }) {
  const { workspaceId } = account
  const events = await tx
    .select({ id: calendarEvent.id, startsAt: calendarEvent.startsAt, attendees: calendarEvent.attendees })
    .from(calendarEvent)
    .where(and(eq(calendarEvent.workspaceId, workspaceId), eq(calendarEvent.accountId, account.id)))
    // The timeline is ordered by when an entry was written: the earlier meeting goes first.
    .orderBy(asc(calendarEvent.startsAt), asc(calendarEvent.id))
  if (events.length === 0) return

  const contactsAt = new Map<string, { contactId: string; companyId: string | null }[]>()
  for (const { address, ...contact } of await listEmailAddresses(tx, workspaceId)) {
    const list = contactsAt.get(address)
    if (list) list.push(contact)
    else contactsAt.set(address, [contact])
  }
  const links = await tx
    .select({ eventId: calendarEventContact.eventId, contactId: calendarEventContact.contactId })
    .from(calendarEventContact)
    .innerJoin(calendarEvent, eq(calendarEvent.id, calendarEventContact.eventId))
    .where(and(eq(calendarEventContact.workspaceId, workspaceId), eq(calendarEvent.accountId, account.id)))
  const linked = new Map<string, Set<string>>()
  for (const { eventId, contactId } of links) linked.set(eventId, (linked.get(eventId) ?? new Set()).add(contactId))

  const stale: { eventId: string; contactId: string }[] = []
  for (const event of events) {
    const current = linked.get(event.id) ?? new Set<string>()
    const found = new Set<string>()
    for (const attendee of event.attendees) {
      // The owner of the calendar is in every meeting of theirs, even if saved as a contact.
      if (attendee.self || attendee.email === account.email) continue
      for (const { contactId, companyId } of contactsAt.get(attendee.email) ?? []) {
        if (found.has(contactId)) continue
        found.add(contactId)
        if (current.has(contactId)) continue
        await tx
          .insert(calendarEventContact)
          .values({ workspaceId, eventId: event.id, contactId })
          .onConflictDoNothing()
        const at = event.startsAt < new Date() ? event.startsAt : undefined
        await recordMeeting(tx, { workspaceId, calendarEventId: event.id, contactId, companyId, at })
      }
    }
    for (const contactId of current) if (!found.has(contactId)) stale.push({ eventId: event.id, contactId })
  }
  if (stale.length === 0) return

  // A deleted contact keeps its meetings, for Undo to bring back with it.
  const live = new Set(
    await listLiveContactIds(
      tx,
      workspaceId,
      stale.map((link) => link.contactId),
    ),
  )
  for (const { eventId, contactId } of stale) {
    if (!live.has(contactId)) continue
    await tx
      .delete(calendarEventContact)
      .where(
        and(
          eq(calendarEventContact.workspaceId, workspaceId),
          eq(calendarEventContact.eventId, eventId),
          eq(calendarEventContact.contactId, contactId),
        ),
      )
    await removeMeeting(tx, { workspaceId, calendarEventId: eventId, contactId })
  }
}
