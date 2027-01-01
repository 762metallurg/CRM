// What has been typed and not yet seen among the chat's messages. Kept outside the components, so that it survives
// switching chats and leaving the inbox.
import { TRPCClientError } from '@trpc/client'
import { useMemo, useSyncExternalStore } from 'react'
import { holdPage } from '../../lib/leave-warning.ts'
import { queryClient, trpc } from '../../lib/trpc.ts'

export const drafts = new Map<string, string>()

export interface Unsent {
  key: string
  conversationId: string
  text: string
  at: string
  /** The server's id once it has accepted the message. */
  id?: string
  error?: 'DISCONNECTED' | 'NETWORK'
}

let items: Unsent[] = []
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}
function set(next: Unsent[]) {
  items = next
  // A message the server never accepted, a failed one included, is kept nowhere else.
  holdPage(
    'messages',
    next.some((item) => !item.id),
  )
  for (const listener of listeners) listener()
}
const change = (key: string, changes: Partial<Unsent>) =>
  set(items.map((item) => (item.key === key ? { ...item, ...changes } : item)))

export const useUnsent = () => useSyncExternalStore(subscribe, () => items)

export function useUnsentOf(conversationId: string) {
  const all = useUnsent()
  return useMemo(() => all.filter((item) => item.conversationId === conversationId), [all, conversationId])
}

export const discard = (keys: string[]) => set(items.filter((item) => !keys.includes(item.key)))

async function deliver({ key, conversationId, text }: Unsent) {
  const options = trpc.conversations.send.mutationOptions()
  try {
    // One at a time within a chat, so that messages arrive in the order they were typed.
    const { id } = await queryClient
      .getMutationCache()
      .build(queryClient, { ...options, scope: { id: `send-${conversationId}` } })
      .execute({ conversationId, text, clientKey: key })
    change(key, { id })
  } catch (error) {
    const disconnected = error instanceof TRPCClientError && error.message === 'DISCONNECTED'
    change(key, { error: disconnected ? 'DISCONNECTED' : 'NETWORK' })
  }
  void queryClient.invalidateQueries(trpc.conversations.pathFilter())
}

export function send(conversationId: string, text: string) {
  const item: Unsent = { key: crypto.randomUUID(), conversationId, text, at: new Date().toISOString() }
  set([...items, item])
  void deliver(item)
}

export function resend(key: string) {
  const item = items.find((i) => i.key === key)
  if (!item) return
  change(key, { error: undefined })
  void deliver(item)
}
