import type { QueryKey } from '@tanstack/react-query'
import { invalidateRecords } from './invalidate.ts'
import { queryClient } from './trpc.ts'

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
