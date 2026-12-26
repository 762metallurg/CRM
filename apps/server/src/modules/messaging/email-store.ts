// Saving an email as a message of its thread, whether it was copied from a mailbox or made up by the simulator.
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { EmailAddress, EmailMessage } from '../../integrations/email.ts'
import type { Tx } from '../../platform/context.ts'
import type { Db } from '../../platform/db.ts'
import { markContactActive } from '../contacts/index.ts'
import { recordMessage } from '../timeline/index.ts'
import { conversation, integrationAccount, message } from './schema.ts'

export interface EmailAccount {
  id: string
  workspaceId: string
  /** The account's own address, lower case. */
  email: string
}

/** Contacts' addresses: what mail is matched by. */
export type AddressBook = Map<string, { contactId: string; companyId: string | null; vouched: boolean }>

/** The account was disconnected while its mail was being copied: nothing more is saved. */
export class AccountGone extends Error {}

/**
 * Saving a copied email and recording what became of a sent one take turns, or both could save the same message.
 */
export const lockMail = (tx: Tx, accountId: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`mail:${accountId}`}))`)

/** Throws once the account is disconnected. The lock makes a disconnect wait for what is being saved. */
export async function assertStillConnected(tx: Tx, accountId: string) {
  const [row] = await tx
    .select({ id: integrationAccount.id })
    .from(integrationAccount)
    .where(and(eq(integrationAccount.id, accountId), isNull(integrationAccount.disconnectedAt)))
    .for('share')
  if (!row) throw new AccountGone()
}

const sameText = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim()
const sameAddresses = (a: string[], b: string[]) => [...a].sort().join() === [...b].sort().join()

/** The latest message of a conversation decides what its row in the inbox shows. */
export const preview = (body: string, subject: string) => (body || subject).slice(0, 200)

/** Gives a conversation the thread id Gmail assigned, or moves its message to the conversation that has it. */
export async function joinThread(
  tx: Tx,
  account: { id: string; workspaceId: string },
  sent: { messageId: string; conversationId: string; threadId: string },
) {
  const { messageId, conversationId, threadId } = sent
  const ofWorkspace = (id: string) => and(eq(conversation.workspaceId, account.workspaceId), eq(conversation.id, id))
  const [current] = await tx.select().from(conversation).where(ofWorkspace(conversationId))
  if (!current?.externalChatId.startsWith('new:')) return conversationId
  const [other] = await tx
    .select({ id: conversation.id, lastMessageAt: conversation.lastMessageAt })
    .from(conversation)
    .where(
      and(
        eq(conversation.workspaceId, account.workspaceId),
        eq(conversation.accountId, account.id),
        eq(conversation.externalChatId, threadId),
      ),
    )
    .for('update')
  if (!other) {
    await tx.update(conversation).set({ externalChatId: threadId }).where(ofWorkspace(conversationId))
    return conversationId
  }
  await tx
    .update(message)
    .set({ conversationId: other.id })
    .where(and(eq(message.workspaceId, account.workspaceId), eq(message.id, messageId)))
  if (current.lastMessageAt >= other.lastMessageAt) {
    const { preview, previewKind, lastDirection, lastMessageAt } = current
    await tx
      .update(conversation)
      .set({ preview, previewKind, lastDirection, lastMessageAt })
      .where(ofWorkspace(other.id))
  }
  await dropIfEmpty(tx, account.workspaceId, conversationId)
  return other.id
}

export async function dropIfEmpty(tx: Tx, workspaceId: string, conversationId: string) {
  await tx
    .delete(conversation)
    .where(
      and(
        eq(conversation.workspaceId, workspaceId),
        eq(conversation.id, conversationId),
        sql`not exists (select 1 from ${message} where ${message.conversationId} = ${conversation.id})`,
      ),
    )
}

/**
 * A message sent from here that turns up in the mailbox before, or without, the send having been recorded: by its
 * `Message-ID`, or else by being the same letter to the same people.
 */
async function adoptSent(tx: Tx, account: EmailAccount, email: EmailMessage) {
  const unrecorded = await tx
    .select({
      id: message.id,
      conversationId: message.conversationId,
      rfcMessageId: message.rfcMessageId,
      subject: message.subject,
      body: message.body,
      to: message.toAddresses,
      statusAt: message.statusAt,
    })
    .from(message)
    .innerJoin(conversation, eq(conversation.id, message.conversationId))
    .where(
      and(
        eq(message.workspaceId, account.workspaceId),
        eq(conversation.accountId, account.id),
        eq(message.direction, 'out'),
        isNull(message.externalId),
        inArray(message.status, ['sending', 'failed']),
      ),
    )
  const to = email.to.map((one) => one.address)
  const found =
    unrecorded.find((row) => row.rfcMessageId && row.rfcMessageId === email.messageId) ??
    unrecorded.find(
      (row) =>
        Math.abs(row.statusAt.getTime() - email.sentAt.getTime()) < 10 * 60_000 &&
        row.subject === email.subject &&
        sameAddresses(row.to ?? [], to) &&
        sameText(row.body, email.text),
    )
  if (!found) return null
  await tx
    .update(message)
    .set({ externalId: email.externalId, rfcMessageId: email.messageId, status: 'sent', error: null })
    .where(and(eq(message.workspaceId, account.workspaceId), eq(message.id, found.id)))
  return joinThread(tx, account, {
    messageId: found.id,
    conversationId: found.conversationId,
    threadId: email.threadId,
  })
}

/** Who the thread is with: the first of these people who is a contact. */
export function counterpart(email: EmailMessage, book: AddressBook, outgoing: boolean) {
  const people: EmailAddress[] = outgoing
    ? [...email.to, ...email.cc, ...email.bcc]
    : [email.from, ...email.to, ...email.cc, ...email.bcc]
  for (const person of people) {
    const contact = book.get(person.address)
    if (contact) return { ...person, ...contact }
  }
  return null
}

export const isOutgoing = (account: EmailAccount, email: EmailMessage) =>
  email.sent || email.from.address === account.email

/**
 * Saves a message once, however often it is found. Returns its conversation when something changed, and null when
 * it was already there or is with no contact.
 */
export function storeEmail(
  db: Db,
  account: EmailAccount,
  email: EmailMessage,
  book: AddressBook,
  /** New mail, as opposed to the first copy of older mail: it counts as unread and as activity. */
  live: boolean,
) {
  return db.transaction(async (tx) => {
    await lockMail(tx, account.id)
    await assertStillConnected(tx, account.id)
    const [known] = await tx
      .select({ id: message.id })
      .from(message)
      .innerJoin(conversation, eq(conversation.id, message.conversationId))
      .where(
        and(
          eq(message.workspaceId, account.workspaceId),
          eq(conversation.accountId, account.id),
          eq(message.externalId, email.externalId),
        ),
      )
    if (known) return null
    const outgoing = isOutgoing(account, email)
    if (outgoing) {
      const adopted = await adoptSent(tx, account, email)
      if (adopted) return adopted
    }
    const other = counterpart(email, book, outgoing)
    if (!other) return null

    const where = and(eq(conversation.accountId, account.id), eq(conversation.externalChatId, email.threadId))
    await tx
      .insert(conversation)
      .values({
        workspaceId: account.workspaceId,
        accountId: account.id,
        externalChatId: email.threadId,
        contactId: other.contactId,
        subject: email.subject,
        name: other.name ?? other.address,
        // So that the message below counts as the latest.
        lastMessageAt: new Date(0),
      })
      .onConflictDoNothing()
    const [chat] = await tx.select().from(conversation).where(where).for('update')
    if (!chat) throw new Error('conversation missing after insert')

    const sentAt = new Date(Math.min(email.sentAt.getTime(), Date.now()))
    const [saved] = await tx
      .insert(message)
      .values({
        // Ids order the thread, so an old message gets an id of its own time.
        id: sql`uuidv7(${sentAt.toISOString()}::timestamptz - clock_timestamp())`,
        workspaceId: account.workspaceId,
        conversationId: chat.id,
        direction: outgoing ? 'out' : 'in',
        status: outgoing ? 'sent' : 'received',
        body: email.text,
        subject: email.subject,
        rfcMessageId: email.messageId,
        inReplyTo: email.inReplyTo,
        rfcReferences: email.references,
        fromAddress: email.from.address,
        toAddresses: email.to.map((one) => one.address),
        ccAddresses: email.cc.map((one) => one.address),
        replyToAddresses: email.replyTo.map((one) => one.address),
        externalId: email.externalId,
        sentAt,
        statusAt: sentAt,
      })
      .onConflictDoNothing()
      .returning({ id: message.id })
    if (!saved) return null

    // Unread unless we have written since, whatever order the two turned up in.
    if (live && !outgoing) {
      await tx
        .update(conversation)
        .set({ unread: sql`${conversation.unread} + 1` })
        .where(
          and(
            eq(conversation.workspaceId, account.workspaceId),
            eq(conversation.id, chat.id),
            sql`not exists (select 1 from ${message} where ${message.workspaceId} = ${account.workspaceId}
              and ${message.conversationId} = ${chat.id} and ${message.direction} = 'out'
              and ${message.status} <> 'failed' and ${message.sentAt} >= ${sentAt.toISOString()}::timestamptz)`,
          ),
        )
    }

    if (sentAt >= chat.lastMessageAt) {
      await tx
        .update(conversation)
        .set({
          preview: preview(email.text, email.subject),
          previewKind: 'text',
          lastDirection: outgoing ? 'out' : 'in',
          lastMessageAt: sentAt,
          // Answering, from here or from Gmail, means it has been read.
          ...(outgoing && { unread: 0 }),
        })
        .where(and(eq(conversation.workspaceId, account.workspaceId), eq(conversation.id, chat.id)))
    }
    await tx
      .update(integrationAccount)
      .set({ lastMessageAt: sql`greatest(${integrationAccount.lastMessageAt}, ${sentAt.toISOString()}::timestamptz)` })
      .where(and(eq(integrationAccount.workspaceId, account.workspaceId), eq(integrationAccount.id, account.id)))

    // Mail with an address the owner has not taken over must not show members even that something arrived.
    const shared = [email.from, ...email.to, ...email.cc].some((one) => book.get(one.address)?.vouched)
    const linked =
      live && shared && chat.contactId ? await markContactActive(tx, account.workspaceId, chat.contactId) : undefined
    const companyId =
      linked?.companyId ?? [...book.values()].find((one) => one.contactId === chat.contactId)?.companyId ?? null
    await recordMessage(tx, {
      workspaceId: account.workspaceId,
      actorId: null,
      messageId: saved.id,
      contactId: chat.contactId,
      companyId,
      at: sentAt,
    })
    return chat.id
  })
}
