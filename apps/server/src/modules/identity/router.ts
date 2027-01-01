import { router, workspaceProcedure } from '../../platform/trpc.ts'
import { listMembers } from './service.ts'

export const identityRouter = router({
  members: workspaceProcedure.query(({ ctx }) => listMembers(ctx.db, ctx.workspaceId)),
  me: workspaceProcedure.query(({ ctx }) => ({
    user: { id: ctx.user.id, name: ctx.user.name, email: ctx.user.email },
    workspace: { id: ctx.workspaceId, name: ctx.membership.workspaceName },
    role: ctx.membership.role,
    demo: ctx.membership.demo,
  })),
})
