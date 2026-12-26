import { and, eq } from 'drizzle-orm'
import type { Tx } from '../../platform/context.ts'
import { company, contact } from './schema.ts'

/** Gives one person's contacts and companies, deleted ones included, to another. */
export async function reassignRecords(tx: Tx, workspaceId: string, from: string, to: string) {
  await tx
    .update(contact)
    .set({ ownerId: to })
    .where(and(eq(contact.workspaceId, workspaceId), eq(contact.ownerId, from)))
  await tx
    .update(company)
    .set({ ownerId: to })
    .where(and(eq(company.workspaceId, workspaceId), eq(company.ownerId, from)))
}

export async function hasRecords(tx: Tx, workspaceId: string) {
  const contacts = await tx.$count(contact, eq(contact.workspaceId, workspaceId))
  return contacts > 0 || (await tx.$count(company, eq(company.workspaceId, workspaceId))) > 0
}
