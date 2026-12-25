import { and, eq, sql } from 'drizzle-orm'
import { ProviderError } from '../../integrations/channel.ts'
import type { Db } from '../../platform/db.ts'
import type { Messaging } from './runtime.ts'
import { conversation, integrationAccount, message } from './schema.ts'

/** The send job. Safe to run twice: only the run that takes the message out of `pending` sends it. */
export async function deliver(db: Db, messaging: Messaging, messageId: string) {
  const [taken] = await db
    .update(message)
    .set({ status: 'sending', statusAt: sql`now()` })
    .where(and(eq(message.id, messageId), eq(message.status, 'pending')))
    .returning({ body: message.body, conversationId: message.conversationId, workspaceId: message.workspaceId })
  if (!taken) return

  const [to] = await db
    .select({
      chatId: conversation.externalChatId,
      accountId: integrationAccount.id,
      provider: integrationAccount.provider,
      sealedToken: integrationAccount.sealedToken,
    })
    .from(conversation)
    .innerJoin(integrationAccount, eq(integrationAccount.id, conversation.accountId))
    .where(eq(conversation.id, taken.conversationId))

  let result: Partial<typeof message.$inferInsert>
  try {
    if (!to || (to.provider === 'telegram' && !to.sealedToken)) throw new ProviderError('INVALID_TOKEN')
    const token = to.sealedToken ? messaging.box.open(to.sealedToken, to.accountId) : ''
    const externalId = await messaging.adapters[to.provider].send(token, to.chatId, taken.body)
    result = { status: 'sent', externalId }
  } catch (error) {
    if (!(error instanceof ProviderError)) console.error('Send failed:', error)
    result = { status: 'failed', error: error instanceof ProviderError ? error.code : 'UNAVAILABLE' }
  }
  await db
    .update(message)
    .set({ ...result, statusAt: sql`now()` })
    .where(eq(message.id, messageId))
  messaging.events.publish(taken.workspaceId, { type: 'conversation', id: taken.conversationId })
}
