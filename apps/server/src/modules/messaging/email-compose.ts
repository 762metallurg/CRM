// Writing a new email to a contact, and making one up for the simulator.
import { randomUUID } from 'node:crypto'
import { type emailSendSchema, type emailSimulateSchema, normalizeEmail } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { EmailMessage } from '../../integrations/email.ts'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import { channelsOf, touchContact } from '../contacts/index.ts'
import { recordMessage } from '../timeline/index.ts'
import { preview, storeEmail } from './email-store.ts'
import type { Messaging } from './runtime.ts'
import { conversation, integrationAccount, message } from './schema.ts'

const refused = (message: string) => new TRPCError({ code: 'BAD_REQUEST', message })
const notFound = () => new TRPCError({ code: 'NOT_FOUND' })

/** The workspace's account of one of these providers, the earlier one in the list first. */
async function emailAccount(ctx: ServiceContext, providers: ('google' | 'simulator')[]) {
  const rows = await ctx.db
    .select({
      id: integrationAccount.id,
      workspaceId: integrationAccount.workspaceId,
      provider: integrationAccount.provider,
      email: integrationAccount.externalId,
      sealedToken: integrationAccount.sealedToken,
    })
    .from(integrationAccount)
    .where(
      and(
        eq(integrationAccount.workspaceId, ctx.workspaceId),
        inArray(integrationAccount.provider, providers),
        isNull(integrationAccount.disconnectedAt),
      ),
    )
  return providers.map((provider) => rows.find((row) => row.provider === provider)).find(Boolean)
}

/** The saved email addresses of a live contact of this workspace, and its name. */
async function recipient(tx: Tx, ctx: ServiceContext, contactId: string) {
  const { companyId } = await touchContact(tx, ctx, contactId)
  const channels = await channelsOf(tx, ctx, contactId)
  const addresses = channels.filter((one) => one.kind === 'email').map((one) => normalizeEmail(one.value))
  return { companyId, addresses }
}

/** Saved as `pending` and sent by the send job, like any reply. Without a mailbox the simulator takes it. */
export async function composeEmail(ctx: ServiceContext, messaging: Messaging, input: z.infer<typeof emailSendSchema>) {
  const account = await emailAccount(ctx, ['google', 'simulator'])
  if (!account) throw refused('DISCONNECTED')
  // Not handed to the simulator instead: the sender would think it had gone.
  if (account.provider === 'google' && !account.sealedToken) throw refused('INVALID_TOKEN')
  const subject = input.subject.replace(/\p{Cc}+/gu, ' ')
  const result = await ctx.db.transaction(async (tx) => {
    // Attempts with the same key take turns, so the later one finds the earlier's email.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`email:${ctx.workspaceId}:${input.clientKey}`}))`)
    const [earlier] = await tx
      .select({ id: message.id, conversationId: message.conversationId })
      .from(message)
      .where(and(eq(message.workspaceId, ctx.workspaceId), eq(message.clientKey, input.clientKey)))
    if (earlier) return earlier

    const { companyId, addresses } = await recipient(tx, ctx, input.contactId)
    if (!addresses.includes(input.to)) throw refused('UNKNOWN_ADDRESS')
    const [chat] = await tx
      .insert(conversation)
      .values({
        workspaceId: ctx.workspaceId,
        accountId: account.id,
        // Until Gmail says which thread it is.
        externalChatId: `new:${input.clientKey}`,
        contactId: input.contactId,
        subject,
        name: input.to,
        preview: preview(input.text, subject),
        lastDirection: 'out',
      })
      .returning({ id: conversation.id })
    if (!chat) throw new Error('conversation insert returned no row')
    const [row] = await tx
      .insert(message)
      .values({
        workspaceId: ctx.workspaceId,
        conversationId: chat.id,
        direction: 'out',
        status: 'pending',
        body: input.text,
        subject,
        toAddresses: [input.to],
        clientKey: input.clientKey,
        authorId: ctx.userId,
      })
      .returning({ id: message.id })
    if (!row) throw new Error('message insert returned no row')
    await recordMessage(tx, {
      workspaceId: ctx.workspaceId,
      actorId: ctx.userId,
      messageId: row.id,
      contactId: input.contactId,
      companyId,
    })
    await messaging.jobs.sendMessage(tx, row.id)
    return { id: row.id, conversationId: chat.id }
  })
  messaging.events.publish(ctx.workspaceId, { type: 'conversation', id: result.conversationId })
  return result
}

/** A made-up email from a contact, saved as a copied one would be. Only the simulator does this. */
export async function simulateEmail(
  ctx: ServiceContext,
  messaging: Messaging,
  input: z.infer<typeof emailSimulateSchema>,
) {
  const account = await emailAccount(ctx, ['simulator'])
  if (!account) throw refused('SIMULATOR_OFF')
  let { contactId, subject } = input
  let threadId: string = randomUUID()
  if (input.conversationId) {
    const [chat] = await ctx.db
      .select()
      .from(conversation)
      .where(
        and(
          eq(conversation.workspaceId, ctx.workspaceId),
          eq(conversation.accountId, account.id),
          eq(conversation.id, input.conversationId),
        ),
      )
    if (!chat || chat.subject === null) throw notFound()
    contactId = chat.contactId ?? undefined
    subject = chat.subject
    threadId = chat.externalChatId
  }
  if (!contactId) throw refused('NO_CONTACT')
  const { companyId, addresses } = await ctx.db.transaction((tx) => recipient(tx, ctx, contactId))
  const from = addresses[0]
  if (!from) throw refused('NO_EMAIL')
  const to = 'demo@nytka.example'
  const email: EmailMessage = {
    externalId: randomUUID(),
    threadId,
    messageId: `<${randomUUID()}@nytka.example>`,
    inReplyTo: null,
    references: [],
    from: { address: from, name: null },
    to: [{ address: to, name: null }],
    cc: [],
    bcc: [],
    replyTo: [],
    sent: false,
    subject: input.conversationId ? `Re: ${subject}` : (subject as string),
    text: input.text,
    sentAt: new Date(),
  }
  const book = new Map([[from, { contactId, companyId, vouched: true }]])
  const conversationId = await storeEmail(ctx.db, { ...account, email: to }, email, book, true)
  if (!conversationId) throw new Error('simulated email was not saved')
  messaging.events.publish(ctx.workspaceId, { type: 'conversation', id: conversationId })
  return { conversationId }
}
