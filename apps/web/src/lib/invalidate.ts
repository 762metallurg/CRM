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
      trpc.calendar,
      trpc.reports,
    ].map((router) => {
      // The same goes for any list on screen that is still loading for the first time, such as a filter just chosen.
      void queryClient.cancelQueries({
        ...router.pathFilter(),
        type: 'active',
        predicate: (query) => query.state.data === undefined,
      })
      return queryClient.invalidateQueries(router.pathFilter())
    }),
  )
}
