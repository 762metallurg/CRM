import type { Db } from './db.ts'

/** What every service needs. Queries are always scoped by `workspaceId`. */
export interface ServiceContext {
  db: Db
  workspaceId: string
  userId: string
}

export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0]
