import { type ChannelKind, normalizeEmail, normalizePhone, normalizeText } from '@nytka/shared'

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
