import { useQuery } from '@tanstack/react-query'
import { trpc } from './trpc.ts'

/** Whether to offer what only the owner may do. The server refuses anyone else whatever the screen shows. */
export const useIsOwner = () => useQuery(trpc.identity.me.queryOptions()).data?.role === 'owner'
