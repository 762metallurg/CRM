// Invitations. The owner copies a link and sends it themselves: there is no email service. The link carries a
// random token of which only the hash is stored.
import { createHash, randomBytes } from 'node:crypto'
import { inviteLifetimeDays } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { and, asc, eq, gt, isNull } from 'drizzle-orm'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import type { Db } from '../../platform/db.ts'
import { invite, membership, user, workspace } from './schema.ts'

const hashOf = (token: string) => createHash('sha256').update(token).digest('hex')

const open = and(isNull(invite.acceptedAt), isNull(invite.revokedAt))

/** Returns the token once: it cannot be read back, so a lost link is replaced by inviting again. */
export async function createInvite(ctx: ServiceContext, email: string) {
  const token = randomBytes(32).toString('base64url')
  const expiresAt = new Date(Date.now() + inviteLifetimeDays * 86_400_000)
  const id = await ctx.db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: membership.id })
      .from(membership)
      .innerJoin(user, eq(user.id, membership.userId))
      .where(and(eq(membership.workspaceId, ctx.workspaceId), eq(user.email, email)))
    if (existing) throw new TRPCError({ code: 'BAD_REQUEST', message: 'ALREADY_MEMBER' })
    await revokeInvitesTo(tx, ctx.workspaceId, email)
    const [row] = await tx
      .insert(invite)
      .values({ workspaceId: ctx.workspaceId, email, tokenHash: hashOf(token), invitedById: ctx.userId, expiresAt })
      // Two invitations to one address at the same moment: the other one stands.
      .onConflictDoNothing()
      .returning({ id: invite.id })
    if (!row) throw new TRPCError({ code: 'CONFLICT' })
    return row.id
  })
  return { id, token, expiresAt }
}

export async function revokeInvitesTo(tx: Tx, workspaceId: string, email: string) {
  await tx
    .update(invite)
    .set({ revokedAt: new Date() })
    .where(and(eq(invite.workspaceId, workspaceId), eq(invite.email, email), open))
}

/** Invitations that can still be used. */
export const listInvites = (db: Db, workspaceId: string) =>
  db
    .select({ id: invite.id, email: invite.email, expiresAt: invite.expiresAt })
    .from(invite)
    .where(and(eq(invite.workspaceId, workspaceId), open, gt(invite.expiresAt, new Date())))
    .orderBy(asc(invite.id))

export async function revokeInvite(ctx: ServiceContext, id: string) {
  const rows = await ctx.db
    .update(invite)
    .set({ revokedAt: new Date() })
    .where(and(eq(invite.workspaceId, ctx.workspaceId), eq(invite.id, id), open))
    .returning({ id: invite.id })
  if (rows.length === 0) throw new TRPCError({ code: 'NOT_FOUND' })
}

const stateOf = (row: typeof invite.$inferSelect): 'revoked' | 'used' | 'expired' | 'ok' =>
  row.revokedAt ? 'revoked' : row.acceptedAt ? 'used' : row.expiresAt <= new Date() ? 'expired' : 'ok'

/** What the holder of a link may know before signing in. */
export async function inviteInfo(db: Db, token: string) {
  const [row] = await db
    .select({ invite, workspaceName: workspace.name })
    .from(invite)
    .innerJoin(workspace, eq(workspace.id, invite.workspaceId))
    .where(eq(invite.tokenHash, hashOf(token)))
  if (!row) return { status: 'unknown' as const }
  const status = stateOf(row.invite)
  if (status !== 'ok') return { status }
  return { status, email: row.invite.email, workspaceName: row.workspaceName }
}

/** The invitation a link stands for, locked so that it is used once. */
export async function lockInvite(tx: Tx, token: string) {
  const [row] = await tx
    .select()
    .from(invite)
    .where(eq(invite.tokenHash, hashOf(token)))
    .for('update')
  return row && { ...row, state: stateOf(row) }
}

export async function markInviteAccepted(tx: Tx, workspaceId: string, id: string, userId: string) {
  await tx
    .update(invite)
    .set({ acceptedAt: new Date(), acceptedById: userId })
    .where(and(eq(invite.workspaceId, workspaceId), eq(invite.id, id)))
}
