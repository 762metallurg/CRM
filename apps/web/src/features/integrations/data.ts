import { useQuery } from '@tanstack/react-query'
import type { inferOutput } from '@trpc/tanstack-react-query'
import { queryClient, trpc } from '../../lib/trpc.ts'

export type Account = inferOutput<typeof trpc.integrations.list>[number]

/** The connected accounts. A bot can stop working while nobody is looking, so each visit asks again. */
export const useAccounts = () => useQuery(trpc.integrations.list.queryOptions(undefined, { refetchOnMount: 'always' }))

export type GoogleStatus = inferOutput<typeof trpc.google.status>

/** What the workspace's Google account can do. Asked again on a visit: access can end at Google. */
export const useGoogleStatus = (enabled = true) => useQuery(trpc.google.status.queryOptions(undefined, { enabled }))

/**
 * What a new email would go out through: the connected Google account, or else the simulator, as the server
 * chooses. `offered` says whether to show the way to write one; `problem`, why it cannot be sent right now.
 */
export function useMailbox() {
  const google = useGoogleStatus().data
  const accounts = useQuery(trpc.integrations.list.queryOptions()).data
  if (!google) return { offered: false }
  const { account, available } = google
  if (account) {
    const problem = !available
      ? 'off'
      : account.needsReconnect
        ? 'reconnect'
        : !account.features.mailSend
          ? 'noSend'
          : undefined
    return { offered: account.features.mailSend, problem } as const
  }
  if (!accounts) return { offered: false }
  return accounts.some((one) => one.provider === 'simulator')
    ? ({ offered: true, simulated: true } as const)
    : ({ offered: false, problem: 'disconnected' } as const)
}

/** Connecting, disconnecting and new messages change what the inbox and Today show. */
export const invalidateMessaging = () =>
  Promise.all(
    [trpc.integrations, trpc.conversations, trpc.google].map((router) =>
      queryClient.invalidateQueries(router.pathFilter()),
    ),
  )
