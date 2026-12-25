import { z } from 'zod'
import { maxEmailLength, maxEmailSubjectLength } from './constants.ts'
import { uuid as id, string } from './records.ts'

/** A new email to a contact. A reply within a thread is an ordinary message: `messageSendSchema`. */
export const emailSendSchema = z.object({
  contactId: id,
  /** One of the contact's saved addresses, which the server checks. */
  to: string().trim().toLowerCase().pipe(z.email()),
  subject: string().trim().min(1).max(maxEmailSubjectLength),
  text: string().trim().min(1).max(maxEmailLength),
  /** Repeated with every attempt, so that one email is not sent twice. */
  clientKey: id,
})
