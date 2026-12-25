import { boolean, foreignKey, index, jsonb, pgTable, primaryKey, text, unique, uuid } from 'drizzle-orm/pg-core'
import type { CalendarAttendee } from '../../integrations/calendar.ts'
import { createdAt, id, time, updatedAt } from '../../platform/columns.ts'
// Schema files may reference other modules' tables, for foreign keys only.
import { contact } from '../contacts/schema.ts'
import { workspace } from '../identity/schema.ts'
import { integrationAccount } from '../messaging/schema.ts'

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspace.id, { onDelete: 'cascade' })

/** Starts the id of a made-up meeting from the simulator; a calendar's own ids have no colon. */
export const testPrefix = 'test:'

/** A meeting copied from a connected calendar. A cancelled one is deleted. */
export const calendarEvent = pgTable(
  'calendar_event',
  {
    id: id(),
    workspaceId: workspaceId(),
    accountId: uuid('account_id').notNull(),
    externalId: text('external_id').notNull(),
    title: text('title').notNull(),
    location: text('location'),
    url: text('url'),
    meetingUrl: text('meeting_url'),
    /** See `CalendarEventData` for what these hold when `allDay`. */
    startsAt: time('starts_at').notNull(),
    endsAt: time('ends_at').notNull(),
    allDay: boolean('all_day').notNull().default(false),
    attendees: jsonb('attendees').$type<CalendarAttendee[]>().notNull().default([]),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('calendar_event_workspace_id_key').on(t.workspaceId, t.id),
    unique('calendar_event_external_key').on(t.accountId, t.externalId),
    foreignKey({
      columns: [t.workspaceId, t.accountId],
      foreignColumns: [integrationAccount.workspaceId, integrationAccount.id],
    }).onDelete('cascade'),
    index('calendar_event_start_idx').on(t.workspaceId, t.startsAt, t.id),
  ],
)

export const calendarEventContact = pgTable(
  'calendar_event_contact',
  {
    workspaceId: workspaceId(),
    eventId: uuid('event_id').notNull(),
    contactId: uuid('contact_id').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.eventId, t.contactId] }),
    foreignKey({
      columns: [t.workspaceId, t.eventId],
      foreignColumns: [calendarEvent.workspaceId, calendarEvent.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.workspaceId, t.contactId],
      foreignColumns: [contact.workspaceId, contact.id],
    }).onDelete('cascade'),
    index('calendar_event_contact_idx').on(t.workspaceId, t.contactId),
  ],
)
