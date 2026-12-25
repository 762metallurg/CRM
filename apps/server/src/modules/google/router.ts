import { TRPCError } from '@trpc/server'
import { router, workspaceProcedure } from '../../platform/trpc.ts'
import { googleAccountOf } from '../messaging/index.ts'
import { disconnectGoogle, googleStatus } from './account.ts'

export const googleRouter = router({
  status: workspaceProcedure.query(({ ctx }) => googleStatus(ctx.service, ctx.google)),
  syncNow: workspaceProcedure.mutation(async ({ ctx }) => {
    const account = await googleAccountOf(ctx.db, ctx.workspaceId)
    if (!ctx.google.setup || !account) throw new TRPCError({ code: 'NOT_FOUND' })
    await ctx.google.requestSync(account.id)
  }),
  disconnect: workspaceProcedure.mutation(({ ctx }) => {
    if (ctx.membership.role !== 'owner') throw new TRPCError({ code: 'FORBIDDEN' })
    return disconnectGoogle(ctx.service, ctx)
  }),
})
