import type { inferOutput } from '@trpc/tanstack-react-query'
import { trpc } from '../../lib/trpc.ts'
import type { GoogleStatus } from '../integrations/data.ts'
import type { ReadOnlyReason } from './Composer.tsx'

/** What the list and an opened chat both know. */
export type Conversation = Omit<inferOutput<typeof trpc.conversations.get>, 'reply'>
export type MessagePage = inferOutput<typeof trpc.conversations.messages>
export type Message = MessagePage['items'][number]
export type Filter = 'all' | 'unanswered' | 'telegram' | 'email'

export const listOptions = (filter: Filter) =>
  trpc.conversations.list.infiniteQueryOptions({ filter }, { getNextPageParam: (page) => page.nextCursor })

export const messagesOptions = (conversationId: string) =>
  trpc.conversations.messages.infiniteQueryOptions(
    { conversationId },
    {
      getNextPageParam: (page) => page.nextCursor,
      // A send that never reports back raises no event: ask again until every message has an outcome.
      refetchInterval: (query) =>
        query.state.data?.pages[0]?.items.some((m) => m.status === 'pending' || m.status === 'sending') ? 5000 : false,
    },
  )

/** The contact's name once the chat is linked, otherwise what the sender calls themselves. */
export const chatName = (chat: Pick<Conversation, 'contactName' | 'name'>) => chat.contactName ?? chat.name

/** The other side of a mail thread: who wrote last, or else whom we wrote to. */
export function threadAddress(chat: Pick<Conversation, 'username'>, newestFirst: Message[]) {
  if (chat.username?.includes('@')) return chat.username
  return (
    newestFirst.find((m) => m.direction === 'in' && m.fromAddress)?.fromAddress ??
    newestFirst.find((m) => m.direction === 'out' && m.toAddresses?.length)?.toAddresses?.[0]
  )
}

/** Why nothing can be sent here. Until Google's state is known the composer is offered; the server still checks. */
export function readOnlyReason(
  chat: Pick<Conversation, 'provider' | 'connected'>,
  google: GoogleStatus | undefined,
): ReadOnlyReason | undefined {
  if (chat.provider !== 'google') return chat.connected ? undefined : 'disconnected'
  if (!chat.connected) return 'googleDisconnected'
  if (!google) return undefined
  if (!google.available) return 'googleOff'
  if (google.account?.needsReconnect) return 'googleReconnect'
  if (google.account && !google.account.features.mailSend) return 'googleNoSend'
}
