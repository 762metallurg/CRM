import { z } from 'zod'
import {
  currencies,
  dealSorts,
  dealStatuses,
  isDayInRange,
  maxDealAmount,
  maxDealContacts,
  maxPageSize,
  maxStages,
  pageSize,
} from './constants.ts'
import { uuid as id, idSchema, string } from './records.ts'

const name = string().trim().min(1).max(100)
const probability = z.number().int().min(0).max(100)
const stageFields = z.object({ name, probability })

/** The names come from the client, which has them in the user's language. */
export const pipelineCreateSchema = z.object({ name, stages: z.array(stageFields).min(1).max(maxStages) })
export const pipelineRenameSchema = idSchema.extend({ name })

export const stageAddSchema = stageFields.extend({ pipelineId: id })
export const stageUpdateSchema = z.object({ id, name: name.optional(), probability: probability.optional() })
/** Every stage of the pipeline, in the new order. */
export const stageReorderSchema = z.object({ pipelineId: id, stageIds: z.array(id).min(1).max(maxStages) })
/** A stage that holds deals is deleted only together with a place to move them. */
export const stageDeleteSchema = z.object({ id, moveToStageId: id.optional() })

const amount = z.number().int().min(0).max(maxDealAmount)
const currency = z.enum(currencies)
const day = z.iso.date().refine(isDayInRange, 'DAY_OUT_OF_RANGE')
const title = string().trim().min(1).max(200)

export const dealCreateSchema = z.object({
  title,
  stageId: id,
  /** Minor units: kopiykas, cents. */
  amount: amount.default(0),
  currency: currency.default('UAH'),
  companyId: id.nullish(),
  /** A typed company: an existing one with this name is reused. */
  companyName: string().trim().max(200).optional(),
  contactIds: z.array(id).max(maxDealContacts).default([]),
  ownerId: id.optional(),
  expectedCloseOn: day.nullish(),
})

/** Only the fields given are changed. */
export const dealUpdateSchema = z.object({
  id,
  title: title.optional(),
  amount: amount.optional(),
  currency: currency.optional(),
  companyId: id.nullable().optional(),
  companyName: string().trim().max(200).nullable().optional(),
  ownerId: id.nullable().optional(),
  expectedCloseOn: day.nullable().optional(),
})

export const dealMoveSchema = z.object({ id, stageId: id })
export const dealStatusSchema = z.object({
  id,
  status: z.enum(dealStatuses),
  /** Kept only when the deal is lost. */
  lostReason: string().trim().max(500).optional(),
  /** Set by Undo: a deal closed again keeps the moment it was closed before. */
  restore: z.boolean().optional(),
})
/** Contacts are linked one at a time, so that two editors do not undo each other. */
export const dealContactSchema = z.object({ dealId: id, contactId: id })

export const dealBoardSchema = z.object({ pipelineId: id, ownerIds: z.array(id).max(50).optional() })

export const dealListSchema = z.object({
  q: string().trim().max(200).optional(),
  pipelineId: id.optional(),
  status: z.enum(dealStatuses).optional(),
  ownerIds: z.array(id).max(50).optional(),
  companyId: id.optional(),
  contactId: id.optional(),
  /** Only open deals with no open task: the ones that will be forgotten. */
  noNextStep: z.boolean().optional(),
  /** `idle`, the longest without activity first, is not offered in the table. */
  sort: z.enum([...dealSorts, 'idle']).default('created'),
  cursor: string().max(1000).nullish(),
  limit: z.number().int().min(1).max(maxPageSize).default(pageSize),
})

export const dealNoteSchema = z.object({ dealId: id, body: string().trim().min(1).max(10_000) })
