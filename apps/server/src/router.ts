import { identityRouter } from './modules/identity/index.ts'
import { router } from './platform/trpc.ts'

export const appRouter = router({
  identity: identityRouter,
})

export type AppRouter = typeof appRouter
