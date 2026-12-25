import { queryClient, trpc } from './trpc.ts'

/** Call after any change to records: names, counts and next steps appear across all of them. */
export function invalidateRecords() {
  // A first search still on its way may have read from before the change, and invalidating alone would keep it.
  void queryClient.cancelQueries(trpc.search.pathFilter())
  return Promise.all(
    [
      trpc.contacts,
      trpc.companies,
      trpc.deals,
      trpc.pipelines,
      trpc.tasks,
      trpc.timeline,
      trpc.search,
      trpc.conversations,
    ].map((router) => queryClient.invalidateQueries(router.pathFilter())),
  )
}
