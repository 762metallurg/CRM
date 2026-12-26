// Who a reply in a mail thread goes to. The send job and the screen ask here, so what is shown is what happens.
import { sendableEmail } from '@nytka/shared'
import { and, desc, eq, lt } from 'drizzle-orm'
import type { Db } from '../../platform/db.ts'
import { message } from './schema.ts'

export async function replyRecipients(
  db: Db,
  thread: { workspaceId: string; conversationId: string; own: string; before?: string },
) {
  const earlier = await db
    .select({
      direction: message.direction,
      status: message.status,
      subject: message.subject,
      rfcMessageId: message.rfcMessageId,
      references: message.rfcReferences,
      from: message.fromAddress,
      to: message.toAddresses,
      replyTo: message.replyToAddresses,
    })
    .from(message)
    .where(
      and(
        eq(message.workspaceId, thread.workspaceId),
        eq(message.conversationId, thread.conversationId),
        thread.before ? lt(message.id, thread.before) : undefined,
      ),
    )
    .orderBy(desc(message.id))
    .limit(50)
  // What is answered: the latest message that the other side has, or else whatever was there.
  const answered = earlier.find((one) => one.status === 'sent' || one.status === 'received')
  const addressed = answered ?? earlier.find((one) => one.to?.length)

  if (addressed?.direction !== 'in') return { answered, to: addressed?.to ?? [], insteadOf: null }
  const sender = addressed.from
  // A `Reply-To` that cannot be sent to, or that names our own mailbox, is passed over.
  const asked = [...new Set(addressed.replyTo)].filter((one) => one !== thread.own && sendableEmail.test(one))
  const to = asked.length ? asked : sender ? [sender] : []
  // The sender, when the reply goes somewhere else.
  return { answered, to, insteadOf: sender && !to.includes(sender) ? sender : null }
}
