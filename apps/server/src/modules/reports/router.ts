import { reportSchema } from '@nytka/shared'
import { router, workspaceProcedure } from '../../platform/trpc.ts'
import { getReport } from './queries.ts'

export const reportsRouter = router({
  get: workspaceProcedure.input(reportSchema).query(({ ctx, input }) => getReport(ctx.service, input)),
})
