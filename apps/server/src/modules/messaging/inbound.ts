// What happens when a message arrives, however it arrived.
import { and, eq, isNull, sql } from 'drizzle-orm'
import type { InboundMessage } from '../../integrations/channel.ts'
import type { Tx } from '../../platform/context.ts'
import type { Db } from '../../platform/db.ts'
import { findByTelegram } from '../contacts/index.ts'
// Read-only join, for the company a linked contact belongs to.
import { contact } from '../contacts/schema.ts'
import { recordMessage } from '../timeline/index.ts'
import type { Messaging } from './runtime.ts'
import { conversation, integrationAccount, message } from './schema.ts'

export interface Account {
  id: string
  workspaceId: string
}

async function findConversation(tx: Tx, account: Account, inbound: InboundMessage) {
  const where = and(eq(conversation.accountId, account.id), eq(conversation.externalChatId, inbound.chatId))
  const sender = { name: inbound.name, username: inbound.username }
  const [known] = await tx.select().from(conversation).where(where).for('update')
  if (known) {
    await tx.update(conversation).set(sender).where(where)
    return known
  }
  const match = inbound.username ? await findByTelegram(tx, account.workspaceId, inbound.username) : undefined
  await tx
    .insert(conversation)
    .values({
      ...sender,
      workspaceId: account.workspaceId,
      accountId: account.id,
      externalChatId: inbound.chatId,
      contactId: match?.id,
    })
    .onConflictDoNothing()
  const [row] = await tx.select().from(conversation).where(where).for('update')
  if (!row) throw new Error('conversation missing after insert')
  return row
}

/** Saves a message once, however often it is delivered. Returns its conversation when it was new. */
async function store(db: Db, account: Account, inbound: InboundMessage) {
  return db.transaction(async (tx) => {
    const chat = await findConversation(tx, account, inbound)
    const [saved] = await tx
      .insert(message)
      .values({
        workspaceId: account.workspaceId,
        conversationId: chat.id,
        direction: 'in',
        status: 'received',
        kind: inbound.kind,
        body: inbound.text,
        externalId: inbound.externalId,
        sentAt: inbound.sentAt,
      })
      .onConflictDoNothing()
      .returning({ id: message.id })
    if (!saved) return null

    await tx
      .update(conversation)
      .set({
        preview: inbound.text.slice(0, 200),
        previewKind: inbound.kind,
        lastDirection: 'in',
        lastMessageAt: sql`now()`,
        unread: sql`${conversation.unread} + 1`,
      })
      .where(eq(conversation.id, chat.id))
    await tx.update(integrationAccount).set({ lastMessageAt: sql`now()` }).where(eq(integrationAccount.id, account.id))

    const [linked] = chat.contactId
      ? await tx
          .update(contact)
          .set({ lastActivityAt: sql`now()` })
          .where(and(eq(contact.id, chat.contactId), isNull(contact.deletedAt)))
          .returning({ companyId: contact.companyId })
      : []
    await recordMessage(tx, {
      workspaceId: account.workspaceId,
      actorId: null,
      messageId: saved.id,
      contactId: chat.contactId,
      companyId: linked?.companyId ?? null,
    })
    return chat.id
  })
}

export async function receive(db: Db, messaging: Messaging, account: Account, inbound: InboundMessage[]) {
  for (const one of inbound) {
    const conversationId = await store(db, account, one)
    if (conversationId) messaging.events.publish(account.workspaceId, { type: 'conversation', id: conversationId })
  }
}
