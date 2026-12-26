import type { ChannelKind } from '@nytka/shared'
import { normalizeEmail, normalizePhone, normalizeText } from '@nytka/shared'
import { and, eq, inArray, isNull, sql } from 'drizzle-orm'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import type { Db } from '../../platform/db.ts'
import { contact, contactChannel } from './schema.ts'
import { vouchedAddress } from './vouched.ts'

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
export function channelRows(workspaceId: string, contactId: string, channels: ChannelInput[], vouched: boolean) {
  const seen = new Set<ChannelKind>()
  return channels.map((channel) => {
    const isPrimary = !seen.has(channel.kind)
    seen.add(channel.kind)
    return { workspaceId, contactId, ...channel, normalized: normalizeChannel(channel), isPrimary, vouched }
  })
}

export const contactSearchText = (name: string, channels: ChannelInput[]) =>
  normalizeText([name, ...channels.map(normalizeChannel)].join(' '))

/** A contact's channels: by kind, the primary one first, then in the order they were added. */
export const channelsOf = (db: Db | Tx, ctx: ServiceContext, contactId: string) =>
  db
    .select({
      id: contactChannel.id,
      kind: contactChannel.kind,
      value: contactChannel.value,
      /** False for an email address the owner has not taken over yet, under this or another contact. */
      shared: sql<boolean>`(${contactChannel}.kind <> 'email' or ${vouchedAddress(
        ctx.workspaceId,
        (address) => sql`${address} = ${contactChannel}.normalized`,
      )})`,
    })
    .from(contactChannel)
    .where(and(eq(contactChannel.workspaceId, ctx.workspaceId), eq(contactChannel.contactId, contactId)))
    .orderBy(contactChannel.kind, sql`${contactChannel.isPrimary} desc`, contactChannel.id)

/** Which of these contacts are not deleted. */
export async function listLiveContactIds(db: Db | Tx, workspaceId: string, ids: string[]) {
  const rows = await db
    .select({ id: contact.id })
    .from(contact)
    .where(and(eq(contact.workspaceId, workspaceId), inArray(contact.id, ids), isNull(contact.deletedAt)))
  return rows.map((row) => row.id)
}

/** Every saved email address of the workspace's contacts: what mail and meetings are matched by. */
export const listEmailAddresses = (db: Db | Tx, workspaceId: string) =>
  db
    .select({
      address: contactChannel.normalized,
      contactId: contact.id,
      companyId: contact.companyId,
      vouched: contactChannel.vouched,
    })
    .from(contactChannel)
    .innerJoin(contact, eq(contact.id, contactChannel.contactId))
    .where(
      and(eq(contactChannel.workspaceId, workspaceId), eq(contactChannel.kind, 'email'), isNull(contact.deletedAt)),
    )
    .orderBy(contactChannel.id)
