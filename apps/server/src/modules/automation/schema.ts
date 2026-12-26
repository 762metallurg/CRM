import { type RuleDefinition, type RunReason, runStatuses } from '@nytka/shared'
import { boolean, foreignKey, index, jsonb, pgEnum, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core'
import { createdAt, id, time, updatedAt } from '../../platform/columns.ts'
// Schema files may reference other modules' tables, for foreign keys only.
import { workspace } from '../identity/schema.ts'

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspace.id, { onDelete: 'cascade' })

export const automationRule = pgTable(
  'automation_rule',
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text('name').notNull(),
    enabled: boolean('enabled').notNull(),
    definition: jsonb('definition').$type<RuleDefinition>().notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: time('deleted_at'),
  },
  (t) => [unique('automation_rule_workspace_id_key').on(t.workspaceId, t.id)],
)

export const runStatus = pgEnum('automation_run_status', runStatuses)

/** What a rule did, once for each thing that set it off. */
export const automationRun = pgTable(
  'automation_run',
  {
    id: id(),
    workspaceId: workspaceId(),
    ruleId: uuid('rule_id').notNull(),
    /** Names the thing that set the rule off, so that a job delivered twice acts once. */
    key: text('key').notNull(),
    status: runStatus('status').notNull(),
    reason: text('reason').$type<RunReason>(),
    /** The deal's title or the chat's name as it was. */
    subject: text('subject').notNull(),
    /** No foreign keys: the log outlives what it is about, and writing it must not lock anything. */
    dealId: uuid('deal_id'),
    conversationId: uuid('conversation_id'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('automation_run_key').on(t.workspaceId, t.key),
    foreignKey({
      columns: [t.workspaceId, t.ruleId],
      foreignColumns: [automationRule.workspaceId, automationRule.id],
    }).onDelete('cascade'),
    index('automation_run_rule_idx').on(t.workspaceId, t.ruleId, t.id),
    index('automation_run_recent_idx').on(t.workspaceId, t.id),
  ],
)
