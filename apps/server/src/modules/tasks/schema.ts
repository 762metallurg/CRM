import { date, foreignKey, index, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core'
import { createdAt, id, time, updatedAt } from '../../platform/columns.ts'
// Schema files may reference other modules' tables, for foreign keys only.
import { company, contact } from '../contacts/schema.ts'
import { deal } from '../deals/schema.ts'
import { user, workspace } from '../identity/schema.ts'

export const task = pgTable(
  'task',
  {
    id: id(),
    workspaceId: uuid('workspace_id')
      .notNull()
      .references(() => workspace.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    /** The calendar day it is due, where the user is. */
    dueOn: date('due_on', { mode: 'string' }),
    /** The moment it is due, when it has a time. */
    dueAt: time('due_at'),
    assigneeId: uuid('assignee_id').references(() => user.id, { onDelete: 'set null' }),
    contactId: uuid('contact_id'),
    companyId: uuid('company_id'),
    dealId: uuid('deal_id'),
    doneAt: time('done_at'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: time('deleted_at'),
  },
  (t) => [
    unique('task_workspace_id_key').on(t.workspaceId, t.id),
    foreignKey({
      columns: [t.workspaceId, t.contactId],
      foreignColumns: [contact.workspaceId, contact.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.workspaceId, t.companyId],
      foreignColumns: [company.workspaceId, company.id],
    }).onDelete('cascade'),
    foreignKey({ columns: [t.workspaceId, t.dealId], foreignColumns: [deal.workspaceId, deal.id] }).onDelete('cascade'),
    index('task_due_idx').on(t.workspaceId, t.dueOn, t.dueAt, t.id),
    index('task_deal_idx').on(t.workspaceId, t.dealId),
    index('task_contact_idx').on(t.workspaceId, t.contactId),
    index('task_company_idx').on(t.workspaceId, t.companyId),
  ],
)
