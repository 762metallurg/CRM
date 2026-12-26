import { and, eq, ne, sql } from 'drizzle-orm'
import { ProviderError } from '../../integrations/channel.ts'
import type { Db } from '../../platform/db.ts'
import { replyRecipients } from './email-recipients.ts'
import { dropIfEmpty, joinThread, lockMail } from './email-store.ts'
import type { Messaging } from './runtime.ts'
import { conversation, integrationAccount, message } from './schema.ts'

const replySubject = (subject: string) => (/^re:/i.test(subject) ? subject : `Re: ${subject}`.trim())

/**
 * Sends a saved outgoing email. Called by the send job, which has already claimed the message and records the
 * result, so it runs once for each attempt and never repeats one by itself.
 */
export async function sendEmail(
  db: Db,
  messaging: Messaging,
  { messageId, accountId }: { messageId: string; accountId: string },
): Promise<{ externalId: string }> {
  const [found] = await db
    .select({
      message,
      threadId: conversation.externalChatId,
      subject: conversation.subject,
      from: integrationAccount.externalId,
    })
    .from(message)
    .innerJoin(conversation, eq(conversation.id, message.conversationId))
    .innerJoin(integrationAccount, eq(integrationAccount.id, conversation.accountId))
    .where(and(eq(message.id, messageId), eq(integrationAccount.id, accountId)))
  const { email } = messaging
  if (!found || !email) throw new ProviderError('UNAVAILABLE')
  const { message: saved, from } = found
  const thisMessage = and(eq(message.workspaceId, saved.workspaceId), eq(message.id, saved.id))

  const { answered, to: recipients } = await replyRecipients(db, {
    workspaceId: saved.workspaceId,
    conversationId: saved.conversationId,
    own: from,
    before: saved.id,
  })
  // Set on a new email, and kept from the first attempt of a reply.
  const to = saved.toAddresses?.length ? saved.toAddresses : recipients
  if (to.length === 0) throw new ProviderError('UNAVAILABLE')
  const subject = saved.subject ?? replySubject(answered?.subject ?? found.subject ?? '')
  const inReplyTo = answered?.rfcMessageId ?? null
  const references = inReplyTo ? [...(answered?.references ?? []), inReplyTo] : []
  const rfcMessageId = `<${saved.id}.nytka@${from.split('@')[1]}>`

  const token = await email.accessToken(accountId)
  // Saved before sending, so that the copy in the mailbox is recognised even if nothing is recorded after it.
  await db
    .update(message)
    .set({ subject, toAddresses: to, fromAddress: from, inReplyTo, rfcReferences: references, rfcMessageId })
    .where(thisMessage)

  let sent: { externalId: string; threadId: string }
  try {
    sent = await email.adapter.send(token, {
      from,
      to,
      subject,
      text: saved.body,
      messageId: rfcMessageId,
      threadId: found.threadId.startsWith('new:') ? undefined : found.threadId,
      inReplyTo: inReplyTo ?? undefined,
      references,
    })
  } catch (error) {
    // Refused, so nothing went. A new token is fetched for the next attempt, which is the sender's to make.
    if (error instanceof ProviderError && error.code === 'INVALID_TOKEN') {
      await email.accessToken(accountId, { fresh: true }).catch(() => {})
    }
    throw error
  }

  const conversationId = await db.transaction(async (tx) => {
    await lockMail(tx, accountId)
    // A sync may have copied it from the mailbox in the meantime.
    const copies = await tx
      .select({ id: message.id, conversationId: message.conversationId })
      .from(message)
      .innerJoin(conversation, eq(conversation.id, message.conversationId))
      .where(
        and(
          eq(message.workspaceId, saved.workspaceId),
          eq(conversation.accountId, accountId),
          eq(message.externalId, sent.externalId),
          ne(message.id, saved.id),
        ),
      )
    for (const copy of copies) {
      await tx.delete(message).where(and(eq(message.workspaceId, saved.workspaceId), eq(message.id, copy.id)))
      await dropIfEmpty(tx, saved.workspaceId, copy.conversationId)
    }
    await tx
      .update(message)
      .set({ externalId: sent.externalId, status: 'sent', error: null, statusAt: sql`now()` })
      .where(thisMessage)
    // Read again: a sync may have moved it to the thread's conversation.
    const [current] = await tx.select({ conversationId: message.conversationId }).from(message).where(thisMessage)
    return joinThread(
      tx,
      { id: accountId, workspaceId: saved.workspaceId },
      { messageId: saved.id, conversationId: current?.conversationId ?? saved.conversationId, threadId: sent.threadId },
    )
  })
  if (conversationId !== saved.conversationId) {
    messaging.events.publish(saved.workspaceId, { type: 'conversation', id: conversationId })
  }

  // Gmail may give it another `Message-ID`, which a later reply has to name. Not worth failing a sent email.
  try {
    const copy = await email.adapter.get(await email.accessToken(accountId), sent.externalId)
    if (copy?.messageId) await db.update(message).set({ rfcMessageId: copy.messageId }).where(thisMessage)
  } catch {
    console.error('The sent email could not be read back')
  }
  return { externalId: sent.externalId }
}
