import type { AppRouter } from '@nytka/server/router'
import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink, TRPCClientError } from '@trpc/client'
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query'
import { holdPage } from './leave-warning.ts'
import { setSessionEnded } from './session.ts'

export const isUnauthorized = (error: unknown) =>
  error instanceof TRPCClientError && error.data?.code === 'UNAUTHORIZED'

// A session that ends while the app is open asks to sign in over it: leaving the page would lose typed text.
// Without a cached `me` nobody was signed in here, and the routes send the visitor to sign in.
function onError(error: unknown) {
  if (isUnauthorized(error) && queryClient.getQueryData(trpc.identity.me.queryKey())) setSessionEnded(true)
}

export const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({ onError }),
  mutationCache: new MutationCache({ onError }),
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      retry: (failures, error) => !isUnauthorized(error) && failures < 2,
    },
  },
})

export const trpc = createTRPCOptionsProxy<AppRouter>({
  client: createTRPCClient<AppRouter>({ links: [httpBatchLink({ url: '/trpc' })] }),
  queryClient,
})

// Changes on their way, waiting their turn or held while offline are lost with the page, though the screen already
// shows them. `meta.leavable` marks a call that loses nothing of the person's.
const mutations = queryClient.getMutationCache()
mutations.subscribe(() =>
  holdPage(
    'changes',
    mutations.getAll().some((m) => m.state.status === 'pending' && !m.options.meta?.leavable),
  ),
)
