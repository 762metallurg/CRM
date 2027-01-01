import { idSchema, inviteCreateSchema, inviteTokenSchema, memberRemoveSchema } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { ownerProcedure, publicProcedure, realOwnerProcedure, router, workspaceProcedure } from '../../platform/trpc.ts'
import { createInvite, inviteInfo, revokeInvite } from '../identity/index.ts'
import { acceptInvite, removeMember, teamOverview } from './service.ts'

export const teamRouter = router({
  overview: ownerProcedure.query(({ ctx }) => teamOverview(ctx.service)),
  invite: realOwnerProcedure
    .input(inviteCreateSchema)
    .mutation(({ ctx, input }) => createInvite(ctx.service, input.email)),
  revokeInvite: ownerProcedure.input(idSchema).mutation(({ ctx, input }) => revokeInvite(ctx.service, input.id)),
  remove: ownerProcedure
    .input(memberRemoveSchema)
    .mutation(({ ctx, input }) => removeMember(ctx.service, ctx.messaging.events, input.userId)),
  // Both are mutations so that the token travels in the body: the address of a query ends up in the request log.
  inviteInfo: publicProcedure.input(inviteTokenSchema).mutation(({ ctx, input }) => inviteInfo(ctx.db, input.token)),
  accept: workspaceProcedure.input(inviteTokenSchema).mutation(({ ctx, input }) => {
    // The copy is about to be deleted, and its visitor with it.
    if (ctx.membership.demo) throw new TRPCError({ code: 'FORBIDDEN', message: 'DEMO' })
    return acceptInvite(ctx.db, ctx.messaging.events, ctx.user, input.token)
  }),
})
