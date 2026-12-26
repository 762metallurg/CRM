import type { ChannelKind } from '@nytka/shared/constants'
import { useMutation } from '@tanstack/react-query'
import { optimistic } from '../../lib/optimistic.ts'
import { trpc } from '../../lib/trpc.ts'
import type { Contact } from './data.ts'

export type Channel = Contact['channels'][number]

/** Marks a channel that the server has not answered for yet, so it cannot be changed or removed. */
export const isPending = (channel: Channel) => channel.id.startsWith('pending-')

/** Each change names one channel, so it cannot undo what someone else did to the others. */
export function useChannels(contactId: string) {
  const key = trpc.contacts.get.queryKey({ id: contactId })
  // Changes to one contact go to the server in the order they were made.
  const scope = { id: `contact-${contactId}` }
  const change = <Input>(apply: (channels: Channel[], input: Input) => Channel[]) =>
    optimistic<Contact, Input>(key, (contact, input) => ({ ...contact, channels: apply(contact.channels, input) }))

  const add = useMutation({
    ...trpc.contacts.addChannel.mutationOptions(
      change<{ kind: ChannelKind; value: string }>((channels, { kind, value }) => [
        ...channels,
        // Whether it is shared is the server's to say.
        { id: `pending-${channels.length}`, kind, value, shared: true },
      ]),
    ),
    scope,
  })
  const update = useMutation({
    ...trpc.contacts.updateChannel.mutationOptions(
      change<{ channelId: string; value: string }>((channels, { channelId, value }) =>
        channels.map((c) => (c.id === channelId ? { ...c, value } : c)),
      ),
    ),
    scope,
  })
  const remove = useMutation({
    ...trpc.contacts.removeChannel.mutationOptions(
      change<{ channelId: string }>((channels, { channelId }) => channels.filter((c) => c.id !== channelId)),
    ),
    scope,
  })
  const share = useMutation({
    ...trpc.contacts.shareChannel.mutationOptions(
      change<{ channelId: string }>((channels, { channelId }) =>
        channels.map((c) => (c.id === channelId ? { ...c, shared: true } : c)),
      ),
    ),
    scope,
  })
  // Where it belongs is the server's to say, so it appears with the answer.
  const restore = useMutation({
    ...trpc.contacts.restoreChannel.mutationOptions(change((channels) => channels)),
    scope,
  })

  return {
    add: (kind: ChannelKind, value: string) => add.mutateAsync({ contactId, kind, value }),
    update: (channelId: string, value: string) => update.mutateAsync({ contactId, channelId, value }),
    remove: (channelId: string) => remove.mutateAsync({ contactId, channelId }),
    share: (channelId: string) => share.mutateAsync({ contactId, channelId }),
    restore: (channelId: string, removed: { kind: ChannelKind; value: string; primary: boolean; vouched: boolean }) =>
      restore.mutateAsync({ contactId, channelId, ...removed }),
  }
}
