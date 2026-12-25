import type { inferOutput } from '@trpc/tanstack-react-query'
import { trpc } from '../../lib/trpc.ts'

export type Conversation = inferOutput<typeof trpc.conversations.get>
export type MessagePage = inferOutput<typeof trpc.conversations.messages>
export type Message = MessagePage['items'][number]
export type Filter = 'all' | 'unanswered'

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
