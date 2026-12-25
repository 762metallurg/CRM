import type { WorkspaceRole } from '@nytka/shared'
import { eq } from 'drizzle-orm'
import type { Db } from '../../platform/db.ts'
import { membership, user, workspace } from './schema.ts'

export interface Membership {
  workspaceId: string
  workspaceName: string
  role: WorkspaceRole
}

async function findMembership(db: Db, userId: string): Promise<Membership | undefined> {
  const [row] = await db
    .select({ workspaceId: membership.workspaceId, workspaceName: workspace.name, role: membership.role })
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
