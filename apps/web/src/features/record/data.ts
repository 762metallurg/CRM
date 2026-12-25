import type { QueryKey } from '@tanstack/react-query'
import { TRPCClientError } from '@trpc/client'
import type { inferOutput } from '@trpc/tanstack-react-query'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { queryClient, type trpc } from '../../lib/trpc.ts'

export type Contact = inferOutput<typeof trpc.contacts.get>
export type Company = inferOutput<typeof trpc.companies.get>
export type Member = inferOutput<typeof trpc.identity.members>[number]
export type TimelinePage = inferOutput<typeof trpc.timeline.list>
export type Activity = TimelinePage['items'][number]

/** Messages raised from inside the open panel go to its own toaster. */
export const toasterId = 'record'
export const undoDuration = 10_000
/** A failure nobody is looking at stays long enough to be read and copied from. */
export const lostDuration = 20_000

export const isNotFound = (error: unknown) => error instanceof TRPCClientError && error.data?.code === 'NOT_FOUND'
export const retryUnlessNotFound = (failures: number, error: unknown) => !isNotFound(error) && failures < 2

/** Mutation options that show the change at once and take it back if the server refuses it. */
export function optimistic<Data, Input>(key: QueryKey, apply: (data: Data, input: Input) => Data) {
  return {
    async onMutate(input: Input) {
      await queryClient.cancelQueries({ queryKey: key })
      const previous = queryClient.getQueryData<Data>(key)
      if (previous !== undefined) queryClient.setQueryData<Data>(key, apply(previous, input))
      return { previous }
    },
    onError(_error: unknown, _input: Input, context: { previous: Data | undefined } | undefined) {
      if (context?.previous !== undefined) queryClient.setQueryData(key, context.previous)
    },
    onSettled() {
      // With more changes still on the way, a refetch now would briefly undo them on screen.
      if (queryClient.isMutating() <= 1) void invalidateRecords()
    },
  }
}
