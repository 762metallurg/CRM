import { foreignKey, index, jsonb, pgEnum, pgTable, text, uniqueIndex, uuid } from 'drizzle-orm/pg-core'
import { createdAt, id, time, updatedAt } from '../../platform/columns.ts'
// Schema files may reference other modules' tables, for foreign keys only.
import { calendarEvent } from '../calendar/schema.ts'
import { company, contact } from '../contacts/schema.ts'
import { deal } from '../deals/schema.ts'
import { user, workspace } from '../identity/schema.ts'
import { message } from '../messaging/schema.ts'
import { task } from '../tasks/schema.ts'

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspace.id, { onDelete: 'cascade' })

export const note = pgTable(
  'note',
  {
    id: id(),
    workspaceId: workspaceId(),
    body: text('body').notNull(),
    authorId: uuid('author_id').references(() => user.id, { onDelete: 'set null' }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: time('deleted_at'),
  },
  (t) => [index('note_search_idx').using('gin', t.body.op('gin_trgm_ops'))],
)

export const activityType = pgEnum('activity_type', [
  'created',
  'note',
  'imported',
  'deal_created',
  'stage_changed',
  'deal_won',
  'deal_lost',
  'deal_reopened',
  'task_done',
  'message',
  'meeting',
])

export const activity = pgTable(
  'activity',
  {
    id: id(),
    workspaceId: workspaceId(),
    type: activityType('type').notNull(),
    actorId: uuid('actor_id').references(() => user.id, { onDelete: 'set null' }),
    contactId: uuid('contact_id'),
    companyId: uuid('company_id'),
    dealId: uuid('deal_id'),
    taskId: uuid('task_id'),
    messageId: uuid('message_id'),
    calendarEventId: uuid('calendar_event_id'),
    noteId: uuid('note_id').references(() => note.id, { onDelete: 'cascade' }),
    data: jsonb('data').$type<Record<string, unknown>>().notNull().default({}),
    occurredAt: createdAt(),
  },
  (t) => [
    foreignKey({
      columns: [t.workspaceId, t.contactId],
      foreignColumns: [contact.workspaceId, contact.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.workspaceId, t.companyId],
      foreignColumns: [company.workspaceId, company.id],
    }).onDelete('cascade'),
    foreignKey({ columns: [t.workspaceId, t.dealId], foreignColumns: [deal.workspaceId, deal.id] }).onDelete('cascade'),
    foreignKey({ columns: [t.workspaceId, t.taskId], foreignColumns: [task.workspaceId, task.id] }).onDelete('cascade'),
    foreignKey({
      columns: [t.workspaceId, t.messageId],
      foreignColumns: [message.workspaceId, message.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.workspaceId, t.calendarEventId],
      foreignColumns: [calendarEvent.workspaceId, calendarEvent.id],
    }).onDelete('cascade'),
    // One entry for a meeting on each contact's timeline, however often it is synced.
    uniqueIndex('activity_meeting_key').on(t.workspaceId, t.calendarEventId, t.contactId),
    index('activity_message_idx').on(t.workspaceId, t.messageId),
    index('activity_deal_idx').on(t.workspaceId, t.dealId, t.id),
    index('activity_task_idx').on(t.workspaceId, t.taskId),
    index('activity_contact_idx').on(t.workspaceId, t.contactId, t.id),
    index('activity_company_idx').on(t.workspaceId, t.companyId, t.id),
  ],
)
