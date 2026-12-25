import { currencies, dealStatuses } from '@nytka/shared'
import { sql } from 'drizzle-orm'
import {
  bigint,
  date,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
  uuid,
} from 'drizzle-orm/pg-core'
import { createdAt, id, time, updatedAt } from '../../platform/columns.ts'
// Schema files may reference other modules' tables, for foreign keys only.
import { company, contact } from '../contacts/schema.ts'
import { user, workspace } from '../identity/schema.ts'

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspace.id, { onDelete: 'cascade' })

export const pipeline = pgTable(
  'pipeline',
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text('name').notNull(),
    createdAt: createdAt(),
    deletedAt: time('deleted_at'),
  },
  (t) => [unique('pipeline_workspace_id_key').on(t.workspaceId, t.id)],
)

export const stage = pgTable(
  'stage',
  {
    id: id(),
    workspaceId: workspaceId(),
    pipelineId: uuid('pipeline_id').notNull(),
    name: text('name').notNull(),
    position: integer('position').notNull(),
    /** Chance of winning from this stage, in percent. */
    probability: integer('probability').notNull(),
    /** Stages are kept after deletion: the stage history points at them. */
    deletedAt: time('deleted_at'),
  },
  (t) => [
    unique('stage_pipeline_key').on(t.workspaceId, t.pipelineId, t.id),
    foreignKey({
      columns: [t.workspaceId, t.pipelineId],
      foreignColumns: [pipeline.workspaceId, pipeline.id],
    }).onDelete('cascade'),
  ],
)

export const dealStatus = pgEnum('deal_status', dealStatuses)
export const currency = pgEnum('currency', currencies)

export const deal = pgTable(
  'deal',
  {
    id: id(),
    workspaceId: workspaceId(),
    pipelineId: uuid('pipeline_id').notNull(),
    stageId: uuid('stage_id').notNull(),
    title: text('title').notNull(),
    /** Minor units of `currency`. Amounts in different currencies are never added up. */
    amount: bigint('amount', { mode: 'number' }).notNull().default(0),
    currency: currency('currency').notNull().default('UAH'),
    status: dealStatus('status').notNull().default('open'),
    companyId: uuid('company_id'),
    ownerId: uuid('owner_id').references(() => user.id, { onDelete: 'set null' }),
    expectedCloseOn: date('expected_close_on', { mode: 'string' }),
    closedAt: time('closed_at'),
    lostReason: text('lost_reason'),
    searchText: text('search_text').notNull(),
    lastActivityAt: time('last_activity_at').notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: time('deleted_at'),
  },
  (t) => [
    unique('deal_workspace_id_key').on(t.workspaceId, t.id),
    // The stage must belong to the deal's pipeline, and both to its workspace.
    foreignKey({
      columns: [t.workspaceId, t.pipelineId, t.stageId],
      foreignColumns: [stage.workspaceId, stage.pipelineId, stage.id],
    }),
    foreignKey({ columns: [t.workspaceId, t.companyId], foreignColumns: [company.workspaceId, company.id] }),
    index('deal_board_idx').on(t.workspaceId, t.pipelineId, t.status, t.stageId),
    index('deal_title_idx').on(t.workspaceId, sql`${t.title} collate "uk-x-icu"`, t.id),
    index('deal_company_idx').on(t.workspaceId, t.companyId),
    index('deal_search_idx').using('gin', t.searchText.op('gin_trgm_ops')),
  ],
)

export const dealContact = pgTable(
  'deal_contact',
  {
    workspaceId: workspaceId(),
    dealId: uuid('deal_id').notNull(),
    contactId: uuid('contact_id').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.dealId, t.contactId] }),
    foreignKey({ columns: [t.workspaceId, t.dealId], foreignColumns: [deal.workspaceId, deal.id] }).onDelete('cascade'),
    foreignKey({
      columns: [t.workspaceId, t.contactId],
      foreignColumns: [contact.workspaceId, contact.id],
    }).onDelete('cascade'),
    index('deal_contact_contact_idx').on(t.workspaceId, t.contactId),
  ],
)

/** One row each time a deal enters a stage or changes status. Reports read it, so it is never edited. */
export const dealStageHistory = pgTable(
  'deal_stage_history',
  {
    id: id(),
    workspaceId: workspaceId(),
    dealId: uuid('deal_id').notNull(),
    pipelineId: uuid('pipeline_id').notNull(),
    stageId: uuid('stage_id').notNull(),
    status: dealStatus('status').notNull(),
    changedById: uuid('changed_by_id').references(() => user.id, { onDelete: 'set null' }),
    changedAt: time('changed_at').notNull().defaultNow(),
  },
  (t) => [
    foreignKey({ columns: [t.workspaceId, t.dealId], foreignColumns: [deal.workspaceId, deal.id] }).onDelete('cascade'),
    foreignKey({
      columns: [t.workspaceId, t.pipelineId, t.stageId],
      foreignColumns: [stage.workspaceId, stage.pipelineId, stage.id],
    }),
    index('deal_stage_history_deal_idx').on(t.workspaceId, t.dealId, t.id),
  ],
)
