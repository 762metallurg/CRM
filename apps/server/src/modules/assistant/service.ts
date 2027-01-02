import { TRPCError } from '@trpc/server'
import type { ModelMessage } from 'ai'
import { and, desc, eq, sql } from 'drizzle-orm'
import { decodeCursor, encodeCursor } from '../../platform/cursor.ts'
import type { Db } from '../../platform/db.ts'
import { type Mention, mentioned } from './mentions.ts'
import { assistantChat, assistantMessage } from './schema.ts'

/** Whose chats these are. Every query is held to it. */
export interface ChatContext {
  db: Db
  workspaceId: string
  membershipId: string
}

const titleLength = 80
/** How much of a chat the model is given again, in messages and in characters. */
const historyMessages = 40
const historyCharacters = 24_000
const shownMessages = 200

const own = (ctx: ChatContext) =>
  and(eq(assistantChat.workspaceId, ctx.workspaceId), eq(assistantChat.membershipId, ctx.membershipId))

const ofChat = (ctx: ChatContext, chatId: string) =>
  and(eq(assistantMessage.workspaceId, ctx.workspaceId), eq(assistantMessage.chatId, chatId))

/** Somebody else's chat is not found, the owner's included. */
async function assertChat(ctx: ChatContext, id: string) {
  const [row] = await ctx.db
    .select({ id: assistantChat.id })
    .from(assistantChat)
    .where(and(own(ctx), eq(assistantChat.id, id)))
  if (!row) throw new TRPCError({ code: 'NOT_FOUND' })
}

/** Opens a new chat, or checks that the one named is the asker's. */
export async function openChat(ctx: ChatContext, id: string | undefined, firstText: string) {
  if (id) {
    await assertChat(ctx, id)
    return id
  }
  const [row] = await ctx.db
    .insert(assistantChat)
    .values({
      workspaceId: ctx.workspaceId,
      membershipId: ctx.membershipId,
      title: firstText.replace(/\s+/g, ' ').slice(0, titleLength),
    })
    .returning({ id: assistantChat.id })
  if (!row) throw new Error('chat insert returned no row')
  return row.id
}

export async function saveMessages(ctx: ChatContext, chatId: string, messages: ModelMessage[]) {
  if (messages.length === 0) return
  await ctx.db.transaction(async (tx) => {
    await tx.insert(assistantMessage).values(messages.map((data) => ({ workspaceId: ctx.workspaceId, chatId, data })))
    await tx
      .update(assistantChat)
      .set({ updatedAt: sql`now()` })
      .where(and(own(ctx), eq(assistantChat.id, chatId)))
  })
}

const latest = async (ctx: ChatContext, chatId: string, limit: number) => {
  const rows = await ctx.db
    .select()
    .from(assistantMessage)
    .where(ofChat(ctx, chatId))
    .orderBy(desc(assistantMessage.id))
    .limit(limit)
  return rows.reverse()
}

/**
 * The end of the chat, cut only before a question, so that a tool call is never parted from its result. The last
 * question and what followed it are kept however long they are.
 */
export async function history(ctx: ChatContext, chatId: string): Promise<ModelMessage[]> {
  const messages = (await latest(ctx, chatId, historyMessages)).map((row) => row.data)
  let size = 0
  let from: number | undefined
  for (let i = messages.length - 1; i >= 0; i--) {
    size += JSON.stringify(messages[i]).length
    if (messages[i]?.role !== 'user') continue
    if (from !== undefined && size > historyCharacters) break
    from = i
  }
  return from === undefined ? [] : messages.slice(from)
}

export async function listChats(ctx: ChatContext, input: { cursor?: string | null; limit: number }) {
  const after = input.cursor ? decodeCursor(input.cursor) : null
  const rows = await ctx.db
    .select({
      id: assistantChat.id,
      title: assistantChat.title,
      updatedAt: assistantChat.updatedAt,
      sortValue: sql<string>`${assistantChat.updatedAt}::text`,
    })
    .from(assistantChat)
    .where(
      and(
        own(ctx),
        after
          ? sql`(${assistantChat.updatedAt}, ${assistantChat.id}) < (${after[0]}::timestamptz, ${after[1]})`
          : undefined,
      ),
    )
    .orderBy(desc(assistantChat.updatedAt), desc(assistantChat.id))
    .limit(input.limit + 1)
  const page = rows.slice(0, input.limit)
  const last = page.at(-1)
  return {
    items: page.map(({ sortValue: _, ...item }) => item),
    nextCursor: rows.length > input.limit && last ? encodeCursor(last.sortValue, last.id) : null,
  }
}

export interface ShownMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  /** The tools run, in order. Their results stay on the server. */
  steps: string[]
  /** The records the answer names, so that the screen can open them. */
  records: Mention[]
  createdAt: Date
}

/** The chat as the screen shows it: the latest messages, oldest first. */
export async function listChatMessages(ctx: ChatContext, chatId: string): Promise<ShownMessage[]> {
  await assertChat(ctx, chatId)
  const shown: ShownMessage[] = []
  /** What each answer's tools returned. */
  const results = new Map<ShownMessage, { tool: string; value: unknown }[]>()
  for (const { id, data, createdAt } of await latest(ctx, chatId, shownMessages)) {
    if (data.role === 'tool') {
      const answer = shown.at(-1)
      if (answer?.role !== 'assistant') continue
      for (const part of data.content) {
        if (part.type !== 'tool-result' || part.output.type !== 'json') continue
        results.get(answer)?.push({ tool: part.toolName, value: part.output.value })
      }
      continue
    }
    if (data.role !== 'user' && data.role !== 'assistant') continue
    const parts = typeof data.content === 'string' ? [{ type: 'text' as const, text: data.content }] : data.content
    const text = parts.map((part) => (part.type === 'text' ? part.text : '')).join('')
    const steps = parts.flatMap((part) => (part.type === 'tool-call' ? [part.toolName] : []))
    // The steps of one answer are saved apart and shown as one.
    const previous = shown.at(-1)
    if (data.role === 'assistant' && previous?.role === 'assistant') {
      previous.text = [previous.text, text].filter(Boolean).join('\n\n')
      previous.steps.push(...steps)
    } else {
      const message: ShownMessage = { id, role: data.role, text, steps, records: [], createdAt }
      shown.push(message)
      results.set(message, [])
    }
  }
  for (const message of shown) message.records = mentioned(message.text, results.get(message) ?? [])
  return shown
}
