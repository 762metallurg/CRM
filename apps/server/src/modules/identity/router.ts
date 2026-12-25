import { router, workspaceProcedure } from '../../platform/trpc.ts'

export const identityRouter = router({
  me: workspaceProcedure.query(({ ctx }) => ({
    user: { name: ctx.user.name, email: ctx.user.email },
    workspace: { id: ctx.workspaceId, name: ctx.membership.workspaceName },
    role: ctx.membership.role,
  })),
})
