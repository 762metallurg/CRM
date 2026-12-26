import { and, eq } from 'drizzle-orm'
import type { Tx } from '../../platform/context.ts'
import { task } from './schema.ts'

/** Gives one person's tasks to another. Who finished one stays on the timeline. */
export async function reassignTasks(tx: Tx, workspaceId: string, from: string, to: string) {
  await tx
    .update(task)
    .set({ assigneeId: to })
    .where(and(eq(task.workspaceId, workspaceId), eq(task.assigneeId, from)))
}

export const hasTasks = async (tx: Tx, workspaceId: string) =>
  (await tx.$count(task, eq(task.workspaceId, workspaceId))) > 0
