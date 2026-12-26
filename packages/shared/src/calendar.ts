import { z } from 'zod'
import { isDayInRange } from './constants.ts'
import { uuid as id, string } from './records.ts'

const day = string().pipe(z.iso.date()).refine(isDayInRange)

/** Meetings that touch any day of the range, both ends included. */
export const meetingListSchema = z
  .object({ from: day, to: day })
  .refine(({ from, to }) => from <= to && Date.parse(to) - Date.parse(from) <= 62 * 86_400_000)

export const meetingUpcomingSchema = z.object({ contactId: id })
