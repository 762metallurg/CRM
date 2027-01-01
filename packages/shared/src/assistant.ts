import { z } from 'zod'
import { locales, maxAssistantTextLength, maxPageSize, pageSize } from './constants.ts'
import { uuid as id, string, timelineRecordSchema } from './records.ts'

const timeZone = string()
  .max(100)
  .refine((zone) => {
    try {
      new Intl.DateTimeFormat('en', { timeZone: zone })
      return true
    } catch {
      return false
    }
  })

/** The body of `POST /api/assistant/chat`, whose answer is a stream of `AssistantEvent`. */
export const assistantRequestSchema = z.object({
  /** Left out to start a chat. */
  chatId: id.optional(),
  text: string().trim().min(1).max(maxAssistantTextLength),
  /** The record open on screen, so that "this contact" means something. */
  open: timelineRecordSchema.optional(),
  /** The user's language. The assistant still answers in the language it is asked in. */
  locale: z.enum(locales).default('uk'),
  timeZone: timeZone.default('Europe/Kyiv'),
})

/** One server-sent event of a reply, in the order things happen. */
export type AssistantEvent =
  | { type: 'chat'; chatId: string }
  | { type: 'text'; delta: string }
  /** A tool is being run, such as `search`. The screen words it. */
  | { type: 'step'; tool: string }
  | { type: 'done' }
  | { type: 'error'; code: 'UNAVAILABLE' | 'TIMEOUT' }

export const assistantChatListSchema = z.object({
  cursor: string().max(1000).nullish(),
  limit: z.number().int().min(1).max(maxPageSize).default(pageSize),
})
export const assistantMessageListSchema = z.object({ chatId: id })
