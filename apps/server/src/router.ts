import { companiesRouter, contactsRouter } from './modules/contacts/index.ts'
import { identityRouter } from './modules/identity/index.ts'
import { searchRouter } from './modules/search/index.ts'
import { timelineRouter } from './modules/timeline/index.ts'
import { router } from './platform/trpc.ts'

export const appRouter = router({
  identity: identityRouter,
  contacts: contactsRouter,
  companies: companiesRouter,
  timeline: timelineRouter,
  search: searchRouter,
})

export type AppRouter = typeof appRouter
