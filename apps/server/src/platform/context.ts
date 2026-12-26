import type { WorkspaceRole } from '@nytka/shared'
import type { Db } from './db.ts'
import type { Jobs } from './jobs.ts'

/** What every service needs. Queries are always scoped by `workspaceId`. */
export interface ServiceContext {
  db: Db
  workspaceId: string
  userId: string
  /** A member sees only what is about a contact of what was copied from Google. */
  role: WorkspaceRole
  /** Where a change announces itself to automation rules. Not set for what a rule does itself. */
  jobs?: Jobs
  /** The name of the rule doing this, when nobody is: the timeline then says so. */
  automation?: string
}

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
