import { idSchema, ruleCreateSchema, ruleEnabledSchema, ruleRunsSchema, ruleUpdateSchema } from '@nytka/shared'
import { ownerProcedure, router, workspaceProcedure } from '../../platform/trpc.ts'
import { createRule, deleteRule, listRules, listRuns, restoreRule, setRuleEnabled, updateRule } from './service.ts'

/** A rule that was just switched on should not wait for the next scheduled check. */
const changesRules = ownerProcedure.use(async ({ ctx, next }) => {
  const result = await next()
  // The change is saved by now, so failing to ask for a check must not report it as lost.
  if (result.ok) {
    await ctx.messaging.jobs.checkRules().catch((error: Error) => console.error('Rule check:', error.message))
  }
  return result
})

export const automationRouter = router({
  list: workspaceProcedure.query(({ ctx }) => listRules(ctx.service)),
  runs: workspaceProcedure.input(ruleRunsSchema).query(({ ctx, input }) => listRuns(ctx.service, input.ruleId)),
  create: changesRules.input(ruleCreateSchema).mutation(({ ctx, input }) => createRule(ctx.service, input)),
  update: changesRules.input(ruleUpdateSchema).mutation(({ ctx, input }) => updateRule(ctx.service, input)),
  setEnabled: changesRules
    .input(ruleEnabledSchema)
    .mutation(({ ctx, input }) => setRuleEnabled(ctx.service, input.id, input.enabled)),
  delete: ownerProcedure.input(idSchema).mutation(({ ctx, input }) => deleteRule(ctx.service, input.id)),
  restore: changesRules.input(idSchema).mutation(({ ctx, input }) => restoreRule(ctx.service, input.id)),
})
