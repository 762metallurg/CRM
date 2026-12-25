// The Telegram Bot API: https://core.telegram.org/bots/api

import type { MessageKind } from '@nytka/shared'
import { z } from 'zod'
import { type ChannelAdapter, type InboundMessage, ProviderError } from '../channel.ts'

const messageSchema = z.object({
  message_id: z.number(),
  date: z.number(),
  chat: z.object({ id: z.number(), type: z.string() }),
  from: z
    .object({
      is_bot: z.boolean(),
      first_name: z.string(),
      last_name: z.string().optional(),
      username: z.string().optional(),
    })
    .optional(),
  text: z.string().optional(),
  caption: z.string().optional(),
  photo: z.unknown().optional(),
  document: z.unknown().optional(),
  voice: z.unknown().optional(),
  audio: z.unknown().optional(),
  video: z.unknown().optional(),
  video_note: z.unknown().optional(),
  sticker: z.object({ emoji: z.string().optional() }).optional(),
  location: z.unknown().optional(),
  contact: z.unknown().optional(),
  poll: z.unknown().optional(),
  dice: z.unknown().optional(),
})
const updateSchema = z.object({ update_id: z.number(), message: z.unknown().optional() })

function kindOf(m: z.infer<typeof messageSchema>): MessageKind {
  if (m.text !== undefined) return 'text'
  if (m.photo) return 'photo'
  if (m.sticker) return 'sticker'
  if (m.voice || m.audio) return 'voice'
  if (m.video || m.video_note) return 'video'
  return m.document ? 'document' : 'other'
}

/** Without any content it is a notice from Telegram itself, such as a pinned message. */
const hasContent = (m: z.infer<typeof messageSchema>) =>
  kindOf(m) !== 'other' || !!(m.location || m.contact || m.poll || m.dice)

/** PostgreSQL cannot store a NUL character. */
const clean = (text: string) => text.replaceAll('\0', '')

/**
 * The messages in one update: from a person, in a private chat. Anything else, including what cannot be read,
 * gives nothing: answering with an error would make Telegram send it again and again.
 */
export function parseUpdate(payload: unknown): { updateId: number | null; messages: InboundMessage[] } {
  const update = updateSchema.safeParse(payload)
  if (!update.success) return { updateId: null, messages: [] }
  const updateId = update.data.update_id
  const parsed = messageSchema.safeParse(update.data.message)
  const m = parsed.data
  if (!m?.from || m.from.is_bot || m.chat.type !== 'private' || !hasContent(m)) return { updateId, messages: [] }
  return {
    updateId,
    messages: [
      {
        chatId: String(m.chat.id),
        externalId: String(m.message_id),
        name: clean([m.from.first_name, m.from.last_name].filter(Boolean).join(' ')).slice(0, 200),
        username: m.from.username ?? null,
        kind: kindOf(m),
        text: clean(m.text ?? m.caption ?? m.sticker?.emoji ?? ''),
        sentAt: new Date(m.date * 1000),
      },
    ],
  }
}

export function telegramApi(baseUrl: string) {
  // The token is part of the address, so no error from here may carry the address or the underlying failure.
  async function call(token: string, method: string, body: object = {}, signal = AbortSignal.timeout(15_000)) {
    let status: number
    let answer: { ok?: boolean; result?: unknown }
    try {
      const response = await fetch(`${baseUrl}/bot${token}/${method}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
        signal,
      })
      status = response.status
      answer = (await response.json()) as typeof answer
    } catch {
      throw new ProviderError('UNAVAILABLE')
    }
    if (answer.ok) return answer.result
    if (status === 401 || status === 404) throw new ProviderError('INVALID_TOKEN')
    throw new ProviderError(status === 403 ? 'BLOCKED' : 'UNAVAILABLE')
  }

  const adapter: ChannelAdapter = {
    async send(token, chatId, text) {
      const sent = await call(token, 'sendMessage', { chat_id: Number(chatId), text })
      return String(z.object({ message_id: z.number() }).parse(sent).message_id)
    },
  }

  return {
    ...adapter,
    async identify(token: string) {
      const me = z.object({ id: z.number(), username: z.string() }).parse(await call(token, 'getMe'))
      return { externalId: String(me.id), name: `@${me.username}` }
    },
    async setWebhook(token: string, url: string, secret: string) {
      await call(token, 'setWebhook', { url, secret_token: secret, allowed_updates: ['message'] })
    },
    async deleteWebhook(token: string) {
      await call(token, 'deleteWebhook')
    },
    /** Long polling, for where Telegram cannot reach the server. */
    async getUpdates(token: string, offset: number, signal: AbortSignal) {
      const result = await call(token, 'getUpdates', { offset, timeout: 25, allowed_updates: ['message'] }, signal)
      return z.array(z.unknown()).parse(result)
    },
  }
}
export type TelegramApi = ReturnType<typeof telegramApi>
