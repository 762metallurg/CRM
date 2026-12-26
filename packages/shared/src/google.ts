import { z } from 'zod'
import { maxEmailLength, maxEmailSubjectLength } from './constants.ts'
import { uuid as id, string } from './records.ts'
import { sendableEmail } from './text.ts'

/** A new email to a contact. A reply within a thread is an ordinary message: `messageSendSchema`. */
export const emailSendSchema = z.object({
  contactId: id,
  /** One of the contact's saved addresses, which the server checks. */
  to: string().trim().toLowerCase().pipe(z.string().regex(sendableEmail)),
  subject: string().trim().min(1).max(maxEmailSubjectLength),
  text: string().trim().min(1).max(maxEmailLength),
  /** Repeated with every attempt, so that one email is not sent twice. */
  clientKey: id,
})

/**
 * A made-up incoming email from a contact, for showing email without a mailbox. Nothing is sent. `contactId`
 * starts a thread; `conversationId` continues one.
 */
export const emailSimulateSchema = z
  .object({
    contactId: id.optional(),
    conversationId: id.optional(),
    /** Of a new thread. */
    subject: string().trim().min(1).max(maxEmailSubjectLength).optional(),
    text: string().trim().min(1).max(maxEmailLength),
  })
  .refine((input) => input.conversationId || (input.contactId && input.subject), { path: ['contactId'] })
