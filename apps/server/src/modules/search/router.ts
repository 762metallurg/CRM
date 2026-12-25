import { searchSchema } from '@nytka/shared'
import { router, workspaceProcedure } from '../../platform/trpc.ts'
import { globalSearch } from './service.ts'

export const searchRouter = router({
  global: workspaceProcedure.input(searchSchema).query(({ ctx, input }) => globalSearch(ctx.service, input.q)),
})
