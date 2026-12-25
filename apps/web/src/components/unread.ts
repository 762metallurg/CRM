import { useQuery } from '@tanstack/react-query'
import { trpc } from '../lib/trpc.ts'

/** Chats with messages nobody has read. */
export const useUnreadChats = () => useQuery(trpc.conversations.counts.queryOptions()).data?.unread ?? 0
