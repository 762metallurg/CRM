import { z } from 'zod'
import { isDayInRange, maxPageSize, pageSize } from './constants.ts'
import { uuid as id, string } from './records.ts'

const title = string().trim().min(1).max(200)
const day = z.iso.date()
const enteredDay = day.refine(isDayInRange, 'DAY_OUT_OF_RANGE')

/**
 * A task is due on a calendar day, and optionally at a moment of it. `on` is that day where the user is, so a
 * task stays on its day in the calendar; `at` is the exact time in UTC.
 */
export const dueSchema = z.object({ on: enteredDay, at: z.iso.datetime().nullable().default(null) })
export type Due = z.input<typeof dueSchema>

const links = { contactId: id.nullish(), companyId: id.nullish(), dealId: id.nullish() }

export const taskCreateSchema = z.object({
  title,
  due: dueSchema.nullish(),
  /** The current user when left out; null for nobody. */
  assigneeId: id.nullable().optional(),
  ...links,
})

/** Only the fields given are changed; `due: null` removes the date. */
export const taskUpdateSchema = z.object({
  id,
  title: title.optional(),
  due: dueSchema.nullable().optional(),
  assigneeId: id.nullable().optional(),
  ...links,
})

export const taskDoneSchema = z.object({ id, done: z.boolean() })

/** One list serves the task page, the calendar, record panels and Today. */
export const taskListSchema = z.object({
  state: z.enum(['open', 'done', 'all']).default('open'),
  assigneeId: id.optional(),
  contactId: id.optional(),
  companyId: id.optional(),
  dealId: id.optional(),
  /** Due on or after, and on or before. Either one leaves out tasks with no date. */
  from: day.optional(),
  to: day.optional(),
  cursor: string().max(1000).nullish(),
  limit: z.number().int().min(1).max(maxPageSize).default(pageSize),
})
