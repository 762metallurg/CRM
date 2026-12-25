import { useQuery } from '@tanstack/react-query'
import type { inferOutput } from '@trpc/tanstack-react-query'
import { queryClient, trpc } from '../../lib/trpc.ts'

export type Account = inferOutput<typeof trpc.integrations.list>[number]

/** The connected accounts. A bot can stop working while nobody is looking, so each visit asks again. */
export const useAccounts = () => useQuery(trpc.integrations.list.queryOptions(undefined, { refetchOnMount: 'always' }))

export type GoogleStatus = inferOutput<typeof trpc.google.status>

/** What the workspace's Google account can do. Asked again on a visit: access can end at Google. */
export const useGoogleStatus = (enabled = true) => useQuery(trpc.google.status.queryOptions(undefined, { enabled }))

/** Connecting, disconnecting and new messages change what the inbox and Today show. */
export const invalidateMessaging = () =>
  Promise.all(
    [trpc.integrations, trpc.conversations, trpc.google].map((router) =>
      queryClient.invalidateQueries(router.pathFilter()),
    ),
  )
