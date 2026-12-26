import { sql } from 'drizzle-orm'
import { boolean, foreignKey, index, pgEnum, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core'
import { createdAt, id, time, updatedAt } from '../../platform/columns.ts'
// Schema files may reference other modules' tables, for foreign keys only.
import { user, workspace } from '../identity/schema.ts'

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspace.id, { onDelete: 'cascade' })
const ownerId = () => uuid('owner_id').references(() => user.id, { onDelete: 'set null' })

export const company = pgTable(
  'company',
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text('name').notNull(),
    domain: text('domain'),
    phone: text('phone'),
    ownerId: ownerId(),
    /** Normalised name, domain and phone, for substring and typo-tolerant search. */
    searchText: text('search_text').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: time('deleted_at'),
  },
  (t) => [
    unique('company_workspace_id_key').on(t.workspaceId, t.id),
    index('company_name_idx').on(t.workspaceId, sql`${t.name} collate "uk-x-icu"`, t.id),
    index('company_search_idx').using('gin', t.searchText.op('gin_trgm_ops')),
  ],
)

export const contact = pgTable(
  'contact',
  {
    id: id(),
    workspaceId: workspaceId(),
    name: text('name').notNull(),
    companyId: uuid('company_id'),
    ownerId: ownerId(),
    /** Normalised name, emails and phones. */
    searchText: text('search_text').notNull(),
    lastActivityAt: time('last_activity_at').notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
    deletedAt: time('deleted_at'),
    /** A contact the owner deleted stays deleted for members: bringing it back would share its mail again. */
    deletedByOwner: boolean('deleted_by_owner').notNull().default(false),
  },
  (t) => [
    unique('contact_workspace_id_key').on(t.workspaceId, t.id),
    // Including the workspace in the key means a contact can never point at another workspace's company.
    foreignKey({ columns: [t.workspaceId, t.companyId], foreignColumns: [company.workspaceId, company.id] }),
    index('contact_name_idx').on(t.workspaceId, sql`${t.name} collate "uk-x-icu"`, t.id),
    index('contact_recent_idx').on(t.workspaceId, t.lastActivityAt, t.id),
    index('contact_company_idx').on(t.workspaceId, t.companyId),
    index('contact_search_idx').using('gin', t.searchText.op('gin_trgm_ops')),
  ],
)

export const channelKind = pgEnum('channel_kind', ['email', 'phone', 'telegram'])

export const contactChannel = pgTable(
  'contact_channel',
  {
    id: id(),
    workspaceId: workspaceId(),
    contactId: uuid('contact_id').notNull(),
    kind: channelKind('kind').notNull(),
    value: text('value').notNull(),
    /** Used for duplicate warnings and to match incoming messages. */
    normalized: text('normalized').notNull(),
    isPrimary: boolean('is_primary').notNull().default(false),
    /**
     * The owner put this address here, or took it over. Only such an address shows members what was copied from
     * Google about it.
     */
    vouched: boolean('vouched').notNull().default(false),
  },
  (t) => [
    foreignKey({
      columns: [t.workspaceId, t.contactId],
      foreignColumns: [contact.workspaceId, contact.id],
    }).onDelete('cascade'),
    index('contact_channel_contact_idx').on(t.contactId),
    index('contact_channel_match_idx').on(t.workspaceId, t.kind, t.normalized),
  ],
)
