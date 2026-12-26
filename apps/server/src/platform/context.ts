import type { WorkspaceRole } from '@nytka/shared'
import type { Db } from './db.ts'

/** What every service needs. Queries are always scoped by `workspaceId`. */
export interface ServiceContext {
  db: Db
  workspaceId: string
  userId: string
  /** A member sees only what is about a contact of what was copied from Google. */
  role: WorkspaceRole
}

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
