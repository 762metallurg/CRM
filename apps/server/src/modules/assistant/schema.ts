import type { ModelMessage } from 'ai'
import { foreignKey, index, jsonb, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core'
import { createdAt, id, updatedAt } from '../../platform/columns.ts'
// Schema files may reference other modules' tables, for foreign keys only.
import { membership, workspace } from '../identity/schema.ts'

const workspaceId = () =>
  uuid('workspace_id')
    .notNull()
    .references(() => workspace.id, { onDelete: 'cascade' })

/** A chat is its writer's alone, and goes when they leave the workspace. */
export const assistantChat = pgTable(
  'assistant_chat',
  {
    id: id(),
    workspaceId: workspaceId(),
    membershipId: uuid('membership_id')
      .notNull()
      .references(() => membership.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique('assistant_chat_workspace_id_key').on(t.workspaceId, t.id),
    index('assistant_chat_recent_idx').on(t.workspaceId, t.membershipId, t.updatedAt, t.id),
  ],
)

/** What was said, with the tool calls and their results, as the model is given it again. */
export const assistantMessage = pgTable(
  'assistant_message',
  {
    id: id(),
    workspaceId: workspaceId(),
    chatId: uuid('chat_id').notNull(),
    data: jsonb('data').$type<ModelMessage>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      columns: [t.workspaceId, t.chatId],
      foreignColumns: [assistantChat.workspaceId, assistantChat.id],
    }).onDelete('cascade'),
    index('assistant_message_chat_idx').on(t.workspaceId, t.chatId, t.id),
  ],
)
