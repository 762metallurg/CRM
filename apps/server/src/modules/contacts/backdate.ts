// For sample data only: see the deals module's backdate.ts.
import { and, eq } from 'drizzle-orm'
import type { Db } from '../../platform/db.ts'
import { contact } from './schema.ts'

export async function backdateContact(db: Db, workspaceId: string, contactId: string, lastActivityAt: Date) {
  await db
    .update(contact)
    .set({ lastActivityAt })
    .where(and(eq(contact.workspaceId, workspaceId), eq(contact.id, contactId)))
}
