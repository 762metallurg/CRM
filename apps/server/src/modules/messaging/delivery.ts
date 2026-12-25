import { and, eq, ne, sql } from 'drizzle-orm'
import { ProviderError } from '../../integrations/channel.ts'
import type { Db } from '../../platform/db.ts'
import { sendEmail } from './email-delivery.ts'
import type { Messaging } from './runtime.ts'
import { conversation, integrationAccount, message } from './schema.ts'

/** A send that has not reported back in this long is taken to have failed. */
const sendTimeout = sql`interval '2 minutes'`
const overdue = sql`${message.statusAt} < now() - ${sendTimeout}`
/** Shown as failed, though nothing has said so. */
export const stuck = sql`${message.status} in ('pending', 'sending') and ${overdue}`

/** The send job. Safe to run twice: only the run that takes the message out of `pending` sends it. */
export async function deliver(db: Db, messaging: Messaging, messageId: string) {
  // Queued for so long that its author has been told it failed: sending it now could repeat what they did instead.
  const [expired] = await db
    .update(message)
    .set({ status: 'failed', error: 'UNAVAILABLE', statusAt: sql`now()` })
    .where(and(eq(message.id, messageId), eq(message.status, 'pending'), overdue))
    .returning({ conversationId: message.conversationId, workspaceId: message.workspaceId })
  if (expired) {
    messaging.events.publish(expired.workspaceId, { type: 'conversation', id: expired.conversationId })
    return
  }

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
      disconnectedAt: integrationAccount.disconnectedAt,
    })
    .from(conversation)
    .innerJoin(integrationAccount, eq(integrationAccount.id, conversation.accountId))
    .where(eq(conversation.id, taken.conversationId))

  let result: Partial<typeof message.$inferInsert>
  try {
    if (!to || to.disconnectedAt) {
      result = { status: 'failed', error: 'DISCONNECTED' }
    } else if (to.provider === 'google') {
      const sent = await sendEmail(db, messaging, { messageId, accountId: to.accountId })
      result = { status: 'sent', externalId: sent.externalId }
    } else {
      const externalId = await messaging.adapters[to.provider].send(openToken(messaging, to), to.chatId, taken.body)
      result = { status: 'sent', externalId }
    }
  } catch (error) {
    if (!(error instanceof ProviderError)) console.error('Send failed:', error)
    result = { status: 'failed', error: error instanceof ProviderError ? error.code : 'UNAVAILABLE' }
  }
  // Where Telegram delivers to us, a failed send is the only sign that the token no longer works.
  if (result.error === 'INVALID_TOKEN' && to?.sealedToken && to.provider !== 'google') {
    await db
      .update(integrationAccount)
      .set({ error: result.error })
      // Not if it has been connected again meanwhile.
      .where(and(eq(integrationAccount.id, to.accountId), eq(integrationAccount.sealedToken, to.sealedToken)))
  }
  await db
    .update(message)
    .set({ ...result, statusAt: sql`now()` })
    // A sync that found the email in the mailbox has already said it went.
    .where(and(eq(message.id, messageId), ne(message.status, 'sent')))
  messaging.events.publish(taken.workspaceId, { type: 'conversation', id: taken.conversationId })
}

/** The simulator has no token. One that is missing or will not open has to be entered again. */
function openToken(messaging: Messaging, account: { provider: string; accountId: string; sealedToken: string | null }) {
  if (account.provider !== 'telegram') return ''
  if (!account.sealedToken) throw new ProviderError('INVALID_TOKEN')
  try {
    return messaging.box.open(account.sealedToken, account.accountId)
  } catch {
    throw new ProviderError('INVALID_TOKEN')
  }
}
