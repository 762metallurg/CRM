import { z } from 'zod'
import {
  channelKinds,
  contactSorts,
  maxBulkIds,
  maxContactChannels,
  maxImportChannels,
  maxImportRows,
  maxPageSize,
  pageSize,
} from './constants.ts'
import { isEmail, isPhone, isTelegram } from './text.ts'

/** PostgreSQL cannot store a NUL character, so it is refused here instead of failing in a query. */
export const string = () => z.string().regex(/^[^\0]*$/)

export const uuid = z.uuid()
const id = uuid
const name = string().trim().min(1).max(200)
const optionalText = string().trim().max(200).optional()

export const contactFilterSchema = z.object({
  q: string().trim().max(200).optional(),
  ownerIds: z.array(id).max(50).optional(),
  companyId: id.optional(),
  activeWithinDays: z.number().int().min(1).max(3650).optional(),
})

export const contactListSchema = contactFilterSchema.extend({
  sort: z.enum(contactSorts).default('name'),
  cursor: string().max(1000).nullish(),
  limit: z.number().int().min(1).max(maxPageSize).default(pageSize),
})

const channelValue = string().trim().min(1).max(200)
const channelChecks = { email: isEmail, phone: isPhone, telegram: isTelegram }
const validChannel = (channel: { kind: keyof typeof channelChecks; value: string }) =>
  channelChecks[channel.kind](channel.value)
const invalidChannel = { message: 'INVALID_CHANNEL', path: ['value'] }

export const channelInputSchema = z
  .object({ kind: z.enum(channelKinds), value: channelValue })
  .refine(validChannel, invalidChannel)

export const channelAddSchema = z
  .object({ contactId: id, kind: z.enum(channelKinds), value: channelValue })
  .refine(validChannel, invalidChannel)
/** The new value is checked against the kind of the channel it replaces, on the server. */
export const channelUpdateSchema = z.object({ contactId: id, channelId: id, value: channelValue })
export const channelRemoveSchema = z.object({ contactId: id, channelId: id })
/**
 * Puts a removed channel back where it was. Its value is not checked again: it may be older than the checks, and
 * Undo has to return exactly what was there.
 */
export const channelRestoreSchema = z.object({
  contactId: id,
  channelId: id,
  kind: z.enum(channelKinds),
  value: channelValue,
  primary: z.boolean(),
  /** As removed. Only the owner is believed. */
  vouched: z.boolean().optional(),
})

export const contactCreateSchema = z.object({
  name,
  companyId: id.nullish(),
  /** Used when the company is typed rather than picked: an existing one with this name is reused. */
  companyName: optionalText,
  ownerId: id.optional(),
  channels: z.array(channelInputSchema).max(maxContactChannels).default([]),
})

/** Only the fields given are changed. Channels are changed one at a time, so that two editors do not undo each other. */
export const contactUpdateSchema = z.object({
  id,
  name: name.optional(),
  companyId: id.nullable().optional(),
  /** A typed company: an existing one with this name is reused. Empty or null takes the company off. */
  companyName: string().trim().max(200).nullable().optional(),
  ownerId: id.nullable().optional(),
})

export const companyListSchema = z.object({
  q: string().trim().max(200).optional(),
  cursor: string().max(1000).nullish(),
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
  domain: string().trim().max(200).nullable().optional(),
  phone: string().trim().max(200).nullable().optional(),
  ownerId: id.nullable().optional(),
})

export const idSchema = z.object({ id })
export const idsSchema = z.object({ ids: z.array(id).min(1).max(maxBulkIds) })
export const assignSchema = idsSchema.extend({ ownerId: id.nullable() })

export const duplicateSchema = z.object({
  email: string().trim().max(200).optional(),
  phone: string().trim().max(200).optional(),
  excludeId: id.optional(),
})

/** A timeline or note belongs to exactly one of these. */
export const recordRefSchema = z.union([z.object({ contactId: id }), z.object({ companyId: id })])
export type RecordRef = z.infer<typeof recordRefSchema>

export const noteBodySchema = string().trim().min(1).max(10_000)
export const noteCreateSchema = z.object({ record: recordRefSchema, body: noteBodySchema })
export const noteUpdateSchema = z.object({ id, body: noteBodySchema })

/** What has a timeline. A deal's notes are added through deals, so this is wider than `recordRefSchema`. */
export const timelineRecordSchema = z.union([recordRefSchema, z.object({ dealId: id })])
export type TimelineRecord = z.infer<typeof timelineRecordSchema>

export const timelineListSchema = z.object({
  record: timelineRecordSchema,
  cursor: string().max(1000).nullish(),
  limit: z.number().int().min(1).max(maxPageSize).default(pageSize),
})

/** Everything matching, in the list's order. */
export const contactExportSchema = contactFilterSchema.extend({ sort: z.enum(contactSorts).default('name') })

// Loose on purpose: a bad value skips its row with a reason instead of rejecting the whole batch.
const importCell = string().max(1000)

export const importRowSchema = z.object({
  name: importCell,
  company: importCell.optional(),
  emails: z.array(importCell).max(maxImportChannels).default([]),
  phones: z.array(importCell).max(maxImportChannels).default([]),
  telegram: importCell.optional(),
  note: string().max(20_000).optional(),
})
export type ImportRow = z.input<typeof importRowSchema>

export const contactImportSchema = z.object({ rows: z.array(importRowSchema).min(1).max(maxImportRows) })

/** Why a row was not imported. */
export type ImportSkipReason = 'noName' | 'tooLong' | 'noteTooLong' | 'duplicateEmail' | 'duplicatePhone'
/** Why a value was left out of a row that was imported. */
export type ImportDropReason = 'invalidEmail' | 'invalidPhone' | 'invalidTelegram'

export const inviteCreateSchema = z.object({ email: string().trim().toLowerCase().max(200).pipe(z.email()) })
export const inviteTokenSchema = z.object({ token: string().min(1).max(100) })
/** Ids of people are better-auth's, which are UUIDs made by the database like the rest. */
export const memberRemoveSchema = z.object({ userId: id })

export const searchSchema = z.object({ q: string().trim().max(200) })
