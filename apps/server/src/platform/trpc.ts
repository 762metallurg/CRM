import { initTRPC, TRPCError } from '@trpc/server'
import type { Google } from '../modules/google/index.ts'
import type { Membership } from '../modules/identity/index.ts'
import type { Messaging } from '../modules/messaging/index.ts'
import type { ServiceContext } from './context.ts'
import type { Db } from './db.ts'

export interface Context {
  db: Db
  messaging: Messaging
  google: Google
  user: { id: string; name: string; email: string } | null
  membership: Membership | null
}

const t = initTRPC.context<Context>().create({
  // An unexpected failure carries query text and values in its message. The log has it; the client does not.
  errorFormatter({ shape, error }) {
    if (error.code !== 'INTERNAL_SERVER_ERROR') return shape
    const { stack: _, ...data } = shape.data
    return { ...shape, message: 'INTERNAL_SERVER_ERROR', data }
  },
})

export const router = t.router
export const createCallerFactory = t.createCallerFactory
export const publicProcedure = t.procedure

/** Every business procedure builds on this, so queries are always scoped to a workspace. */
export const workspaceProcedure = t.procedure.use(({ ctx, next }) => {
  const { user, membership } = ctx
  if (!user || !membership) throw new TRPCError({ code: 'UNAUTHORIZED' })
  const { workspaceId } = membership
  const service: ServiceContext = {
    db: ctx.db,
    workspaceId,
    userId: user.id,
    role: membership.role,
    jobs: ctx.messaging.jobs,
  }
  return next({ ctx: { ...ctx, user, membership, workspaceId, service } })
})

/** People, integrations, pipelines, and import and export are the owner's alone. */
export const ownerProcedure = workspaceProcedure.use(({ ctx, next }) => {
  if (ctx.membership.role !== 'owner') throw new TRPCError({ code: 'FORBIDDEN' })
  return next()
})

/** What reaches outside the app or takes a file, which a demo copy may not do. */
export const realOwnerProcedure = ownerProcedure.use(({ ctx, next }) => {
  if (ctx.membership.demo) throw new TRPCError({ code: 'FORBIDDEN', message: 'DEMO' })
  return next()
})
