import { z } from 'zod'
import { maxEmailLength, maxMessageLength, maxPageSize, pageSize } from './constants.ts'
import { uuid as id, string } from './records.ts'

const page = {
  cursor: string().max(1000).nullish(),
  limit: z.number().int().min(1).max(maxPageSize).default(pageSize),
}
const text = string().trim().min(1).max(maxMessageLength)

/** A bot token as @BotFather gives it. */
export const connectTelegramSchema = z.object({
  token: string()
    .trim()
    .regex(/^\d{5,20}:[A-Za-z0-9_-]{30,100}$/, 'INVALID_TOKEN'),
})

export const conversationListSchema = z.object({
  /**
   * `unanswered`: no reply has reached them since they wrote, and the account is still connected.
   * `telegram`: chats, the simulator's among them. `email`: mail threads.
   */
  filter: z.enum(['all', 'unanswered', 'telegram', 'email']).default('all'),
  contactId: id.optional(),
  ...page,
})
export const messageListSchema = z.object({ conversationId: id, ...page })
export const messageSendSchema = z.object({
  conversationId: id,
  /** An email reply may be long; the server holds a chat message to `maxMessageLength`. */
  text: string().trim().min(1).max(maxEmailLength),
  /** Chosen by the sender and repeated with every attempt, so that one message is not sent twice. */
  clientKey: id.optional(),
})
export const conversationLinkSchema = z.object({ conversationId: id, contactId: id })
/** A new contact from a chat, linked to it. */
export const conversationContactSchema = z.object({
  conversationId: id,
  name: string().trim().min(1).max(200),
  companyName: string().trim().max(200).optional(),
})

/** A made-up incoming message, for showing the inbox without a real account. */
export const simulateSchema = z
  .object({
    /** Continue this chat, or else start one with `sender`. */
    conversationId: id.optional(),
    sender: z
      .object({
        name: string().trim().min(1).max(100),
        username: string()
          .trim()
          .regex(/^[A-Za-z0-9_]{3,32}$/)
          .optional(),
      })
      .optional(),
    text,
  })
  .refine((input) => input.conversationId || input.sender, { path: ['sender'] })
