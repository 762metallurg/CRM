import { queryClient, trpc } from './trpc.ts'

/** Call after any change to records: names, counts and next steps appear across all of them. */
export const invalidateRecords = () =>
  Promise.all(
    [trpc.contacts, trpc.companies, trpc.deals, trpc.pipelines, trpc.tasks, trpc.timeline].map((router) =>
      queryClient.invalidateQueries(router.pathFilter()),
    ),
  )
