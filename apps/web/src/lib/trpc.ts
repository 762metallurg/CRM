import type { AppRouter } from '@nytka/server/router'
import { QueryCache, QueryClient } from '@tanstack/react-query'
import { createTRPCClient, httpBatchLink, TRPCClientError } from '@trpc/client'
import { createTRPCOptionsProxy } from '@trpc/tanstack-react-query'

export const isUnauthorized = (error: unknown) =>
  error instanceof TRPCClientError && error.data?.code === 'UNAUTHORIZED'

export const queryClient = new QueryClient({
  queryCache: new QueryCache({
    // A session that expires while the app is open sends the user back to sign in.
    onError(error, query) {
      if (isUnauthorized(error) && query.state.data !== undefined) window.location.assign('/login')
    },
  }),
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
