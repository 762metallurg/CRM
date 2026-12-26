import { integrationProviders, messageKinds, messageStatuses } from '@nytka/shared'
import { sql } from 'drizzle-orm'
import {
  bigint,
  foreignKey,
  index,
  integer,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { createdAt, id, time } from '../../platform/columns.ts'
// Schema files may reference other modules' tables, for foreign keys only.
import { contact } from '../contacts/schema.ts'
import { user, workspace } from '../identity/schema.ts'

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspace.id, { onDelete: 'cascade' })

export const integrationProvider = pgEnum('integration_provider', integrationProviders)
export const messageDirection = pgEnum('message_direction', ['in', 'out'])
export const messageKind = pgEnum('message_kind', messageKinds)
export const messageStatus = pgEnum('message_status', messageStatuses)

export const integrationAccount = pgTable(
  'integration_account',
  {
    id: id(),
    workspaceId: workspaceId(),
    provider: integrationProvider('provider').notNull(),
    /** The provider's id for the account. */
    externalId: text('external_id').notNull(),
    name: text('name').notNull(),
    /** Sealed with `platform/crypto.ts`. Removed on disconnect. */
    sealedToken: text('sealed_token'),
    webhookSecret: text('webhook_secret').notNull(),
    /** Why the account stopped working, for the settings page. */
    error: text('error'),
    /** The next update to ask for when polling. */
    pollOffset: bigint('poll_offset', { mode: 'number' }).notNull().default(0),
    lastMessageAt: time('last_message_at'),
    createdAt: createdAt(),
    disconnectedAt: time('disconnected_at'),
  },
  (t) => [
    unique('integration_account_workspace_id_key').on(t.workspaceId, t.id),
    // One row per bot and workspace, kept when disconnected: connecting again brings its chats back.
    unique('integration_account_external_key').on(t.workspaceId, t.provider, t.externalId),
    // A bot reports to one place only, so two workspaces cannot both have it.
    uniqueIndex('integration_account_live_key').on(t.provider, t.externalId).where(sql`${t.disconnectedAt} is null`),
  ],
)

export const conversation = pgTable(
  'conversation',
  {
    id: id(),
    workspaceId: workspaceId(),
    accountId: uuid('account_id').notNull(),
    externalChatId: text('external_chat_id').notNull(),
    contactId: uuid('contact_id'),
    /** An email thread's subject. */
    subject: text('subject'),
    /** The sender's name and handle as the provider gives them. */
    name: text('name').notNull(),
    username: text('username'),
    preview: text('preview').notNull().default(''),
    previewKind: messageKind('preview_kind').notNull().default('text'),
    lastDirection: messageDirection('last_direction').notNull().default('in'),
    lastMessageAt: time('last_message_at').notNull().defaultNow(),
    unread: integer('unread').notNull().default(0),
    createdAt: createdAt(),
  },
  (t) => [
    unique('conversation_workspace_id_key').on(t.workspaceId, t.id),
    unique('conversation_chat_key').on(t.accountId, t.externalChatId),
    foreignKey({
      columns: [t.workspaceId, t.accountId],
      foreignColumns: [integrationAccount.workspaceId, integrationAccount.id],
    }).onDelete('cascade'),
    foreignKey({ columns: [t.workspaceId, t.contactId], foreignColumns: [contact.workspaceId, contact.id] }),
    index('conversation_recent_idx').on(t.workspaceId, t.lastMessageAt, t.id),
    index('conversation_contact_idx').on(t.workspaceId, t.contactId),
  ],
)

export const message = pgTable(
  'message',
  {
    id: id(),
    workspaceId: workspaceId(),
    conversationId: uuid('conversation_id').notNull(),
    direction: messageDirection('direction').notNull(),
    kind: messageKind('kind').notNull().default('text'),
    body: text('body').notNull(),
    /** Email only, as is everything down to `ccAddresses`. The headers keep replies in their thread. */
    subject: text('subject'),
    rfcMessageId: text('rfc_message_id'),
    inReplyTo: text('in_reply_to'),
    rfcReferences: text('rfc_references').array(),
    fromAddress: text('from_address'),
    toAddresses: text('to_addresses').array(),
    ccAddresses: text('cc_addresses').array(),
    /** The `Reply-To` header: where the sender asks for answers to go. */
    replyToAddresses: text('reply_to_addresses').array(),
    /** Null until the provider has accepted an outgoing message. */
    externalId: text('external_id'),
    /** The sender's own key for an outgoing message: see `messageSendSchema`. */
    clientKey: uuid('client_key'),
    status: messageStatus('status').notNull(),
    /** A `ProviderError` code. */
    error: text('error'),
    authorId: uuid('author_id').references(() => user.id, { onDelete: 'set null' }),
    sentAt: time('sent_at').notNull().defaultNow(),
    /** When the status last changed: a send that never reports back is shown as failed. */
    statusAt: time('status_at').notNull().defaultNow(),
  },
  (t) => [
    unique('message_workspace_id_key').on(t.workspaceId, t.id),
    unique('message_external_key').on(t.conversationId, t.externalId),
    unique('message_client_key').on(t.workspaceId, t.conversationId, t.clientKey),
    foreignKey({
      columns: [t.workspaceId, t.conversationId],
      foreignColumns: [conversation.workspaceId, conversation.id],
    }).onDelete('cascade'),
    index('message_conversation_idx').on(t.workspaceId, t.conversationId, t.id),
  ],
)

/** Contact addresses whose earlier mail has been copied, so that a new one gets its own first copy. */
export const mailSyncedAddress = pgTable(
  'mail_synced_address',
  {
    workspaceId: workspaceId(),
    accountId: uuid('account_id').notNull(),
    address: text('address').notNull(),
    syncedAt: time('synced_at').notNull().defaultNow(),
  },
  (t) => [
    primaryKey({ columns: [t.accountId, t.address] }),
    foreignKey({
      columns: [t.workspaceId, t.accountId],
      foreignColumns: [integrationAccount.workspaceId, integrationAccount.id],
    }).onDelete('cascade'),
  ],
)
