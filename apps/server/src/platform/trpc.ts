import { initTRPC, TRPCError } from '@trpc/server'
import type { Membership } from '../modules/identity/index.ts'
import type { ServiceContext } from './context.ts'
import type { Db } from './db.ts'

export interface Context {
  db: Db
  user: { id: string; name: string; email: string } | null
  membership: Membership | null
}

const t = initTRPC.context<Context>().create()

export const router = t.router
export const createCallerFactory = t.createCallerFactory
export const publicProcedure = t.procedure

/** Every business procedure builds on this, so queries are always scoped to a workspace. */
export const workspaceProcedure = t.procedure.use(({ ctx, next }) => {
  const { user, membership } = ctx
  if (!user || !membership) throw new TRPCError({ code: 'UNAUTHORIZED' })
  const { workspaceId } = membership
  const service: ServiceContext = { db: ctx.db, workspaceId, userId: user.id }
  return next({ ctx: { ...ctx, user, membership, workspaceId, service } })
})
