import { eq } from 'drizzle-orm'
import type { Tx } from '../../platform/context.ts'
import { integrationAccount } from './schema.ts'

/** Whether anything was ever connected, which is the only way messages and meetings arrive. */
export const hasAccounts = async (tx: Tx, workspaceId: string) =>
  (await tx.$count(integrationAccount, eq(integrationAccount.workspaceId, workspaceId))) > 0
