import { z } from 'zod'
import {
  channelKinds,
  contactSorts,
  maxBulkIds,
  maxImportChannels,
  maxImportRows,
  maxPageSize,
  pageSize,
} from './constants.ts'

const id = z.uuid()
const name = z.string().trim().min(1).max(200)
const optionalText = z.string().trim().max(200).optional()

export const contactFilterSchema = z.object({
  q: z.string().trim().max(200).optional(),
  ownerIds: z.array(id).max(50).optional(),
  companyId: id.optional(),
  activeWithinDays: z.number().int().min(1).max(3650).optional(),
})

export const contactListSchema = contactFilterSchema.extend({
  sort: z.enum(contactSorts).default('name'),
  cursor: z.string().max(1000).nullish(),
  limit: z.number().int().min(1).max(maxPageSize).default(pageSize),
})

export const channelInputSchema = z.object({ kind: z.enum(channelKinds), value: z.string().trim().min(1).max(200) })

export const contactCreateSchema = z.object({
  name,
  companyId: id.nullish(),
  /** Used when the company is typed rather than picked: an existing one with this name is reused. */
  companyName: optionalText,
  ownerId: id.optional(),
  channels: z.array(channelInputSchema).max(20).default([]),
})

/** Only the fields given are changed. `channels`, when given, replaces them all. */
export const contactUpdateSchema = z.object({
  id,
  name: name.optional(),
  companyId: id.nullable().optional(),
  ownerId: id.nullable().optional(),
  channels: z.array(channelInputSchema).max(20).optional(),
})

export const companyListSchema = z.object({
  q: z.string().trim().max(200).optional(),
  cursor: z.string().max(1000).nullish(),
  limit: z.number().int().min(1).max(maxPageSize).default(pageSize),
})

export const companyCreateSchema = z.object({
  name,
  domain: optionalText,
  phone: optionalText,
  ownerId: id.optional(),
})

export const companyUpdateSchema = z.object({
  id,
  name: name.optional(),
  domain: z.string().trim().max(200).nullable().optional(),
  phone: z.string().trim().max(200).nullable().optional(),
  ownerId: id.nullable().optional(),
})

export const idSchema = z.object({ id })
export const idsSchema = z.object({ ids: z.array(id).min(1).max(maxBulkIds) })
export const assignSchema = idsSchema.extend({ ownerId: id.nullable() })

export const duplicateSchema = z.object({
  email: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(200).optional(),
  excludeId: id.optional(),
})

/** A timeline or note belongs to exactly one of these. */
export const recordRefSchema = z.union([z.object({ contactId: id }), z.object({ companyId: id })])
export type RecordRef = z.infer<typeof recordRefSchema>

export const noteBodySchema = z.string().trim().min(1).max(10_000)
export const noteCreateSchema = z.object({ record: recordRefSchema, body: noteBodySchema })
export const noteUpdateSchema = z.object({ id, body: noteBodySchema })

export const timelineListSchema = z.object({
  record: recordRefSchema,
  cursor: z.string().max(1000).nullish(),
  limit: z.number().int().min(1).max(maxPageSize).default(pageSize),
})

/** Everything matching, in the list's order. */
export const contactExportSchema = contactFilterSchema.extend({ sort: z.enum(contactSorts).default('name') })

// Loose on purpose: a bad value skips its row with a reason instead of rejecting the whole batch.
const importCell = z.string().max(1000)

export const importRowSchema = z.object({
  name: importCell,
  company: importCell.optional(),
  emails: z.array(importCell).max(maxImportChannels).default([]),
  phones: z.array(importCell).max(maxImportChannels).default([]),
  telegram: importCell.optional(),
  note: z.string().max(20_000).optional(),
})
export type ImportRow = z.input<typeof importRowSchema>

export const contactImportSchema = z.object({ rows: z.array(importRowSchema).min(1).max(maxImportRows) })

/** Why a row was not imported. */
export type ImportSkipReason = 'noName' | 'tooLong' | 'noteTooLong' | 'duplicateEmail' | 'duplicatePhone'
/** Why a value was left out of a row that was imported. */
export type ImportDropReason = 'invalidEmail' | 'invalidPhone'

export const searchSchema = z.object({ q: z.string().trim().max(200) })
