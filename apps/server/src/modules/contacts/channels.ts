import type { ChannelKind } from '@nytka/shared'
import { normalizeEmail, normalizePhone, normalizeText } from '@nytka/shared'
import { and, eq, sql } from 'drizzle-orm'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import type { Db } from '../../platform/db.ts'
import { contactChannel } from './schema.ts'

export interface ChannelInput {
  kind: ChannelKind
  value: string
}

const normalizers: Record<ChannelKind, (value: string) => string> = {
  email: normalizeEmail,
  phone: normalizePhone,
  telegram: (value) => value.trim().replace(/^@/, '').toLowerCase(),
}

export const normalizeChannel = (channel: ChannelInput) => normalizers[channel.kind](channel.value)

/** Rows for `contact_channel`. The first of each kind is the primary one. */
export function channelRows(workspaceId: string, contactId: string, channels: ChannelInput[]) {
  const seen = new Set<ChannelKind>()
  return channels.map((channel) => {
    const isPrimary = !seen.has(channel.kind)
    seen.add(channel.kind)
    return { workspaceId, contactId, ...channel, normalized: normalizeChannel(channel), isPrimary }
  })
}

export const contactSearchText = (name: string, channels: ChannelInput[]) =>
  normalizeText([name, ...channels.map(normalizeChannel)].join(' '))

/** A contact's channels: by kind, the primary one first, then in the order they were added. */
export const channelsOf = (db: Db | Tx, ctx: ServiceContext, contactId: string) =>
  db
    .select({ id: contactChannel.id, kind: contactChannel.kind, value: contactChannel.value })
    .from(contactChannel)
    .where(and(eq(contactChannel.workspaceId, ctx.workspaceId), eq(contactChannel.contactId, contactId)))
    .orderBy(contactChannel.kind, sql`${contactChannel.isPrimary} desc`, contactChannel.id)
