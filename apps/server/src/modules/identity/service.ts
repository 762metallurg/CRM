import type { WorkspaceRole } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { and, asc, eq, gt, inArray, like, lte, sql } from 'drizzle-orm'
import type { Tx } from '../../platform/context.ts'
import type { Db } from '../../platform/db.ts'
import { membership, session, user, workspace } from './schema.ts'

export interface Membership {
  /** The row itself: what belongs to one person in one workspace hangs on it and goes with it. */
  id: string
  workspaceId: string
  workspaceName: string
  role: WorkspaceRole
  /** A visitor's copy of the demo: nothing real may be connected to it. */
  demo: boolean
}

async function findMembership(db: Db, userId: string): Promise<Membership | undefined> {
  const [row] = await db
    .select({
      id: membership.id,
      workspaceId: membership.workspaceId,
      workspaceName: workspace.name,
      role: membership.role,
      demo: sql<boolean>`${workspace.demoExpiresAt} is not null`,
    })
    .from(membership)
    .innerJoin(workspace, eq(workspace.id, membership.workspaceId))
    .where(eq(membership.userId, userId))
  return row
}

const alreadyCreated = new Error('membership created concurrently')

/** Returns the user's workspace, creating one on first use. Safe to call concurrently. */
export async function ensureMembership(db: Db, user: { id: string; name: string }): Promise<Membership> {
  const existing = await findMembership(db, user.id)
  if (existing) return existing

  try {
    await db.transaction(async (tx) => {
      const [created] = await tx.insert(workspace).values({ name: user.name }).returning({ id: workspace.id })
      if (!created) throw new Error('workspace insert returned no row')
      const inserted = await tx
        .insert(membership)
        .values({ workspaceId: created.id, userId: user.id, role: 'owner' })
        .onConflictDoNothing()
        .returning({ id: membership.id })
      // Another request won: roll back so no orphan workspace is left.
      if (inserted.length === 0) throw alreadyCreated
    })
  } catch (error) {
    if (error !== alreadyCreated) throw error
  }

  const result = await findMembership(db, user.id)
  if (!result) throw new Error('membership missing after creation')
  return result
}

export const listMembers = (db: Db, workspaceId: string) =>
  db
    .select({ id: user.id, name: user.name })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(eq(membership.workspaceId, workspaceId))
    .orderBy(user.name)

/** Everyone in the workspace with their address and role, the owner first. For the owner's eyes only. */
export const listTeam = (db: Db | Tx, workspaceId: string) =>
  db
    .select({ id: user.id, name: user.name, email: user.email, role: membership.role })
    .from(membership)
    .innerJoin(user, eq(user.id, membership.userId))
    .where(eq(membership.workspaceId, workspaceId))
    .orderBy(asc(membership.role), asc(user.name))

/** The person's membership, locked until the transaction ends. */
export async function lockMembership(tx: Tx, userId: string) {
  const [row] = await tx
    .select({ workspaceId: membership.workspaceId, role: membership.role })
    .from(membership)
    .where(eq(membership.userId, userId))
    .for('update')
  return row
}

export const countMembers = (tx: Tx, workspaceId: string) =>
  tx.$count(membership, eq(membership.workspaceId, workspaceId))

/** Nothing can be added to the workspace until the transaction ends: every new row has to lock it too. */
export async function lockWorkspace(tx: Tx, workspaceId: string) {
  await tx.select({ id: workspace.id }).from(workspace).where(eq(workspace.id, workspaceId)).for('update')
}

/** Everything in it goes too, so the caller has made sure that it holds nothing. */
export async function deleteWorkspace(tx: Tx, workspaceId: string) {
  await tx.delete(workspace).where(eq(workspace.id, workspaceId))
}

export async function addMember(tx: Tx, workspaceId: string, userId: string) {
  await tx.insert(membership).values({ workspaceId, userId, role: 'member' })
}

/** Takes the person out of the workspace and signs them out everywhere. */
export async function removeMembership(tx: Tx, workspaceId: string, userId: string) {
  await tx.delete(membership).where(and(eq(membership.workspaceId, workspaceId), eq(membership.userId, userId)))
  await tx.delete(session).where(eq(session.userId, userId))
}

/** Ids of people arrive from the client, so check they belong to this workspace before storing them. */
export async function assertMember(tx: Tx, workspaceId: string, userId: string) {
  const [row] = await tx
    .select({ id: membership.id })
    .from(membership)
    .where(and(eq(membership.workspaceId, workspaceId), eq(membership.userId, userId)))
    // Removing the person waits for what is being given to them, and then takes it back.
    .for('share')
  if (!row) throw new TRPCError({ code: 'BAD_REQUEST', message: 'UNKNOWN_OWNER' })
}

export async function ownerOf(db: Db | Tx, workspaceId: string) {
  const [row] = await db
    .select({ userId: membership.userId })
    .from(membership)
    .where(and(eq(membership.workspaceId, workspaceId), eq(membership.role, 'owner')))
  return row?.userId
}

/** Demo visitors have addresses nothing can be sent to. Only such accounts are ever deleted with their copy. */
export const demoEmailDomain = '@demo.nytka.invalid'

export const countDemoWorkspaces = (db: Db) => db.$count(workspace, gt(workspace.demoExpiresAt, sql`now()`))

/** Makes the person the owner of a fresh demo workspace. Before their first request, which would make a real one. */
export async function createDemoWorkspace(db: Db, userId: string, name: string, expiresAt: Date) {
  await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(workspace)
      .values({ name, demoExpiresAt: expiresAt })
      .returning({ id: workspace.id })
    if (!created) throw new Error('workspace insert returned no row')
    await tx.insert(membership).values({ workspaceId: created.id, userId, role: 'owner' })
  })
}

/** Deletes a demo visitor, their sessions included, and their copy. Refuses anything that is not a demo. */
export async function deleteDemoUser(db: Db, userId: string) {
  await db.transaction(async (tx) => {
    const own = tx.select({ id: membership.workspaceId }).from(membership).where(eq(membership.userId, userId))
    await tx.delete(workspace).where(and(inArray(workspace.id, own), sql`${workspace.demoExpiresAt} is not null`))
    await tx.delete(user).where(and(eq(user.id, userId), like(user.email, `%${demoEmailDomain}`)))
  })
}

/** Deletes every copy past its time, with its visitor. Safe to run twice. Returns how many went. */
export async function purgeExpiredDemos(db: Db) {
  const expired = await db
    .select({ userId: membership.userId })
    .from(workspace)
    .innerJoin(membership, eq(membership.workspaceId, workspace.id))
    .where(lte(workspace.demoExpiresAt, sql`now()`))
  for (const { userId } of expired) await deleteDemoUser(db, userId)
  return expired.length
}
