import { randomUUID } from 'node:crypto'
import type {
  conversationContactSchema,
  conversationListSchema,
  messageListSchema,
  messageSendSchema,
  simulateSchema,
} from '@nytka/shared'
import { maxMessageLength } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { and, desc, eq, gt, isNotNull, isNull, lt, or, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import { decodeCursor, encodeCursor } from '../../platform/cursor.ts'
import { type ChannelInput, insertContact, markContactActive, touchContact } from '../contacts/index.ts'
// Read-only joins, for showing who a chat is with and who answered.
import { company, contact } from '../contacts/schema.ts'
import { user } from '../identity/index.ts'
import { recordMessage, relinkMessages } from '../timeline/index.ts'
import { stuck } from './delivery.ts'
import { simulateEmail } from './email-compose.ts'
import { replyRecipients } from './email-recipients.ts'
import { receive } from './inbound.ts'
import type { Messaging } from './runtime.ts'
import { conversation, integrationAccount, message } from './schema.ts'
import { threadShared } from './visibility.ts'

/** One conversation, when this person may see it. */
const own = (ctx: ServiceContext, id: string) =>
  and(eq(conversation.workspaceId, ctx.workspaceId), eq(conversation.id, id), threadShared(ctx))
const notFound = () => new TRPCError({ code: 'NOT_FOUND' })
const refused = (message: string) => new TRPCError({ code: 'BAD_REQUEST', message })

/**
 * The account is still connected, so the chat can be answered, and no reply has reached them since they last wrote:
 * leaving aside replies that failed, the newest message is theirs. The test of the direction spares most chats the
 * search.
 */
const unanswered = sql<boolean>`${integrationAccount.disconnectedAt} is null and (${conversation.lastDirection} = 'in' or coalesce((
  select ${message.direction} = 'in' from ${message}
  where ${message.workspaceId} = ${conversation.workspaceId} and ${message.conversationId} = ${conversation.id}
    and not (${message.status} = 'failed' or (${stuck}))
  order by ${message.id} desc limit 1
), false))`

const columns = {
  id: conversation.id,
  provider: integrationAccount.provider,
  /** False once the account is disconnected: the chat can be read but not answered. */
  connected: sql<boolean>`${integrationAccount.disconnectedAt} is null`,
  name: conversation.name,
  username: conversation.username,
  /** An email thread's subject, which may be empty; null for a chat. */
  subject: conversation.subject,
  /** Null for an unknown sender, and while the linked contact is deleted. */
  contactId: contact.id,
  contactName: contact.name,
  companyName: company.name,
  preview: conversation.preview,
  previewKind: conversation.previewKind,
  lastDirection: conversation.lastDirection,
  lastMessageAt: conversation.lastMessageAt,
  unread: conversation.unread,
  /** The last thing said is a reply that did not reach them. */
  lastFailed: sql<boolean>`${conversation.lastDirection} = 'out' and coalesce((
    select ${message.status} = 'failed' or (${stuck}) from ${message}
    where ${message.workspaceId} = ${conversation.workspaceId} and ${message.conversationId} = ${conversation.id}
    order by ${message.id} desc limit 1
  ), false)`,
}

const selectConversations = (ctx: ServiceContext) =>
  ctx.db
    .select({ ...columns, sortValue: sql<string>`${conversation.lastMessageAt}::text` })
    .from(conversation)
    .innerJoin(integrationAccount, eq(integrationAccount.id, conversation.accountId))
    .leftJoin(contact, and(eq(contact.id, conversation.contactId), isNull(contact.deletedAt)))
    .leftJoin(company, and(eq(company.id, contact.companyId), isNull(company.deletedAt)))

export async function listConversations(ctx: ServiceContext, input: z.infer<typeof conversationListSchema>) {
  const after = input.cursor ? decodeCursor(input.cursor) : null
  const rows = await selectConversations(ctx)
    .where(
      and(
        eq(conversation.workspaceId, ctx.workspaceId),
        threadShared(ctx),
        input.filter === 'unanswered' ? unanswered : undefined,
        input.filter === 'email' ? isNotNull(conversation.subject) : undefined,
        input.filter === 'telegram' ? isNull(conversation.subject) : undefined,
        input.contactId ? eq(conversation.contactId, input.contactId) : undefined,
        after
          ? sql`(${conversation.lastMessageAt}, ${conversation.id}) < (${after[0]}::timestamptz, ${after[1]})`
          : undefined,
      ),
    )
    .orderBy(desc(conversation.lastMessageAt), desc(conversation.id))
    .limit(input.limit + 1)
  const page = rows.slice(0, input.limit)
  const last = page.at(-1)
  return {
    items: page.map(({ sortValue: _, ...item }) => item),
    nextCursor: rows.length > input.limit && last ? encodeCursor(last.sortValue, last.id) : null,
  }
}

export async function getConversation(ctx: ServiceContext, id: string) {
  const [row] = await selectConversations(ctx).where(own(ctx, id))
  if (!row) throw notFound()
  const { sortValue: _, ...item } = row
  if (item.subject === null) return { ...item, reply: null }
  const [account] = await ctx.db
    .select({ address: integrationAccount.externalId })
    .from(conversation)
    .innerJoin(integrationAccount, eq(integrationAccount.id, conversation.accountId))
    .where(own(ctx, id))
  const { to, insteadOf } = await replyRecipients(ctx.db, {
    workspaceId: ctx.workspaceId,
    conversationId: id,
    own: account?.address ?? '',
  })
  /** Where a reply to an email thread would go. */
  return { ...item, reply: to.length ? { to, insteadOf } : null }
}

export async function conversationCounts(ctx: ServiceContext) {
  const [row] = await ctx.db
    .select({
      unread: sql<number>`count(*) filter (where ${conversation.unread} > 0)::int`,
      unanswered: sql<number>`count(*) filter (where ${unanswered})::int`,
    })
    .from(conversation)
    .innerJoin(integrationAccount, eq(integrationAccount.id, conversation.accountId))
    .where(and(eq(conversation.workspaceId, ctx.workspaceId), threadShared(ctx)))
  return row ?? { unread: 0, unanswered: 0 }
}

/** Newest first. */
export async function listMessages(ctx: ServiceContext, input: z.infer<typeof messageListSchema>) {
  const [chat] = await ctx.db.select({ id: conversation.id }).from(conversation).where(own(ctx, input.conversationId))
  if (!chat) return { items: [], nextCursor: null }
  const rows = await ctx.db
    .select({
      id: message.id,
      direction: message.direction,
      kind: message.kind,
      body: message.body,
      status: sql<
        typeof message.$inferSelect.status
      >`case when ${stuck} then 'failed' else ${message.status}::text end`,
      error: message.error,
      /** Lets the sender's screen recognise its own message when the answer to `send` was lost. */
      clientKey: message.clientKey,
      authorName: user.name,
      sentAt: message.sentAt,
      /** Email only, as is everything below. */
      subject: message.subject,
      fromAddress: message.fromAddress,
      toAddresses: message.toAddresses,
      ccAddresses: message.ccAddresses,
    })
    .from(message)
    .leftJoin(user, eq(user.id, message.authorId))
    .where(
      and(
        eq(message.workspaceId, ctx.workspaceId),
        eq(message.conversationId, input.conversationId),
        input.cursor ? lt(message.id, decodeCursor(input.cursor)[1]) : undefined,
      ),
    )
    .orderBy(desc(message.id))
    .limit(input.limit + 1)
  const items = rows.slice(0, input.limit)
  const last = items.at(-1)
  return { items, nextCursor: rows.length > input.limit && last ? encodeCursor('', last.id) : null }
}

async function lockConversation(tx: Tx, ctx: ServiceContext, id: string) {
  const [row] = await tx.select().from(conversation).where(own(ctx, id)).for('update')
  if (!row) throw notFound()
  return row
}

const changed = (messaging: Messaging, ctx: ServiceContext, id: string) =>
  messaging.events.publish(ctx.workspaceId, { type: 'conversation', id })

async function assertConnected(tx: Tx, accountId: string) {
  const [account] = await tx
    .select({ id: integrationAccount.id })
    .from(integrationAccount)
    .where(and(eq(integrationAccount.id, accountId), isNull(integrationAccount.disconnectedAt)))
  if (!account) throw refused('DISCONNECTED')
}

export async function sendMessage(
  ctx: ServiceContext,
  messaging: Messaging,
  { conversationId, text, clientKey }: z.infer<typeof messageSendSchema>,
) {
  const sent = await ctx.db.transaction(async (tx) => {
    // The lock also makes attempts with the same key take turns, so the later one finds the earlier's message.
    const chat = await lockConversation(tx, ctx, conversationId)
    if (clientKey) {
      const [saved] = await tx
        .select({ id: message.id })
        .from(message)
        .where(
          and(
            eq(message.workspaceId, ctx.workspaceId),
            eq(message.conversationId, conversationId),
            eq(message.clientKey, clientKey),
          ),
        )
      if (saved) return saved
    }
    await assertConnected(tx, chat.accountId)
    // Only email replies may be longer than a chat message.
    if (chat.subject === null && text.length > maxMessageLength) throw refused('TOO_LONG')
    const [row] = await tx
      .insert(message)
      .values({
        workspaceId: ctx.workspaceId,
        conversationId,
        direction: 'out',
        status: 'pending',
        body: text,
        clientKey,
        authorId: ctx.userId,
      })
      .returning({ id: message.id })
    if (!row) throw new Error('message insert returned no row')
    await tx
      .update(conversation)
      .set({
        preview: text.slice(0, 200),
        previewKind: 'text',
        lastDirection: 'out',
        lastMessageAt: sql`now()`,
        unread: 0,
      })
      .where(own(ctx, conversationId))
    const linked = chat.contactId ? await markContactActive(tx, ctx.workspaceId, chat.contactId) : undefined
    await recordMessage(tx, {
      workspaceId: ctx.workspaceId,
      actorId: ctx.userId,
      messageId: row.id,
      contactId: chat.contactId,
      companyId: linked?.companyId ?? null,
    })
    await messaging.jobs.sendMessage(tx, row.id)
    return row
  })
  changed(messaging, ctx, conversationId)
  return sent
}

/** Sends a failed message again. */
export async function retryMessage(ctx: ServiceContext, messaging: Messaging, id: string) {
  const conversationId = await ctx.db.transaction(async (tx) => {
    const [row] = await tx
      .update(message)
      .set({ status: 'pending', error: null, statusAt: sql`now()` })
      .where(
        and(
          eq(message.workspaceId, ctx.workspaceId),
          eq(message.id, id),
          eq(message.direction, 'out'),
          or(eq(message.status, 'failed'), stuck),
        ),
      )
      .returning({ conversationId: message.conversationId })
    if (!row) throw notFound()
    const chat = await lockConversation(tx, ctx, row.conversationId)
    await assertConnected(tx, chat.accountId)
    await messaging.jobs.sendMessage(tx, id)
    return row.conversationId
  })
  changed(messaging, ctx, conversationId)
}

export async function markRead(ctx: ServiceContext, messaging: Messaging, id: string) {
  const rows = await ctx.db
    .update(conversation)
    .set({ unread: 0 })
    .where(and(own(ctx, id), gt(conversation.unread, 0)))
    .returning({ id: conversation.id })
  if (rows.length) changed(messaging, ctx, id)
}

const messagesOf = (conversationId: string) =>
  sql`(select ${message.id} from ${message} where ${message.conversationId} = ${conversationId})`

async function setContact(tx: Tx, ctx: ServiceContext, conversationId: string, contactId: string | null) {
  const chat = await lockConversation(tx, ctx, conversationId)
  // Unlinking a mail thread would take it away from every member, the one asking included.
  if (contactId === null && ctx.role !== 'owner' && chat.subject !== null) {
    const [account] = await tx
      .select({ provider: integrationAccount.provider })
      .from(integrationAccount)
      .where(and(eq(integrationAccount.workspaceId, ctx.workspaceId), eq(integrationAccount.id, chat.accountId)))
    if (account?.provider === 'google') throw new TRPCError({ code: 'FORBIDDEN' })
  }
  const linked = contactId ? await touchContact(tx, ctx, contactId) : undefined
  await tx.update(conversation).set({ contactId }).where(own(ctx, conversationId))
  await relinkMessages(tx, ctx, messagesOf(conversationId), contactId, linked?.companyId ?? null)
}

export async function setConversationContact(
  ctx: ServiceContext,
  messaging: Messaging,
  conversationId: string,
  contactId: string | null,
) {
  await ctx.db.transaction((tx) => setContact(tx, ctx, conversationId, contactId))
  changed(messaging, ctx, conversationId)
}

/** Who an email thread is with, when it has to be told from its messages. */
async function threadAddress(tx: Tx, ctx: ServiceContext, conversationId: string) {
  const [row] = await tx
    .select({ direction: message.direction, from: message.fromAddress, to: message.toAddresses })
    .from(message)
    .where(
      and(
        eq(message.workspaceId, ctx.workspaceId),
        eq(message.conversationId, conversationId),
        // A reply made up in the simulator has no addresses.
        isNotNull(message.fromAddress),
      ),
    )
    .orderBy(desc(message.id))
    .limit(1)
  return row?.direction === 'in' ? row.from : row?.to?.[0]
}

export async function createContactFromChat(
  ctx: ServiceContext,
  /** Null when the caller tells open screens itself, after committing. */
  messaging: Messaging | null,
  input: z.infer<typeof conversationContactSchema>,
) {
  const created = await ctx.db.transaction(async (tx) => {
    const chat = await lockConversation(tx, ctx, input.conversationId)
    const channels: ChannelInput[] = []
    if (chat.subject !== null) {
      const address = await threadAddress(tx, ctx, chat.id)
      if (address) channels.push({ kind: 'email', value: address })
    } else if (chat.username) channels.push({ kind: 'telegram', value: `@${chat.username}` })
    const row = await insertContact(tx, ctx, { name: input.name, companyName: input.companyName, channels })
    await setContact(tx, ctx, input.conversationId, row.id)
    return row
  })
  if (messaging) changed(messaging, ctx, input.conversationId)
  return created
}

export async function simulate(ctx: ServiceContext, messaging: Messaging, input: z.infer<typeof simulateSchema>) {
  const [account] = await ctx.db
    .select({ id: integrationAccount.id, workspaceId: integrationAccount.workspaceId })
    .from(integrationAccount)
    .where(
      and(
        eq(integrationAccount.workspaceId, ctx.workspaceId),
        eq(integrationAccount.provider, 'simulator'),
        isNull(integrationAccount.disconnectedAt),
      ),
    )
  if (!account) throw refused('SIMULATOR_OFF')

  let chatId: string = randomUUID()
  let sender = input.sender
  if (input.conversationId) {
    const [chat] = await ctx.db
      .select()
      .from(conversation)
      .where(and(own(ctx, input.conversationId), eq(conversation.accountId, account.id)))
    if (!chat) throw notFound()
    // An email thread is continued with an email.
    if (chat.subject !== null) {
      await simulateEmail(ctx, messaging, { conversationId: chat.id, text: input.text })
      return
    }
    chatId = chat.externalChatId
    sender = { name: chat.name, username: chat.username ?? undefined }
  }
  if (!sender) throw refused('NO_SENDER')
  await receive(ctx.db, messaging, account, [
    {
      chatId,
      externalId: randomUUID(),
      name: sender.name,
      username: sender.username ?? null,
      kind: 'text',
      text: input.text,
      sentAt: new Date(),
    },
  ])
}

/** The chat a rule for new leads is about. */
export async function leadChat(db: ServiceContext['db'], workspaceId: string, id: string, lock = false) {
  const query = db
    .select({ id: conversation.id, name: conversation.name, contactId: conversation.contactId })
    .from(conversation)
    .where(and(eq(conversation.workspaceId, workspaceId), eq(conversation.id, id)))
  // Locked until the transaction ends, so that nobody links the chat meanwhile.
  const [row] = await (lock ? query.for('update') : query)
  return row
}
