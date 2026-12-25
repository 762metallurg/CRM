import { queryClient, trpc } from './trpc.ts'

/** Call after any change to contacts, companies or notes: names and counts appear in all of them. */
export const invalidateRecords = () =>
  Promise.all(
    [trpc.contacts, trpc.companies, trpc.timeline].map((router) => queryClient.invalidateQueries(router.pathFilter())),
  )
