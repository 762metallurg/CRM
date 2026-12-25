// The `integration_account` rows of Google accounts, for the google module, which owns everything else about
// them. `sealedToken` holds the refresh token.
import { randomUUID } from 'node:crypto'
import { and, eq, isNull, ne, sql } from 'drizzle-orm'
import type { Tx } from '../../platform/context.ts'
import type { Db } from '../../platform/db.ts'
import { integrationAccount } from './schema.ts'

const liveGoogle = () => and(eq(integrationAccount.provider, 'google'), isNull(integrationAccount.disconnectedAt))

const columns = {
  id: integrationAccount.id,
  workspaceId: integrationAccount.workspaceId,
  email: integrationAccount.externalId,
  sealedToken: integrationAccount.sealedToken,
  error: integrationAccount.error,
}

export async function googleAccountOf(db: Db | Tx, workspaceId: string) {
  const [row] = await db
    .select(columns)
    .from(integrationAccount)
    .where(and(eq(integrationAccount.workspaceId, workspaceId), liveGoogle()))
  return row
}

export async function googleAccountById(db: Db, id: string) {
  const [row] = await db
    .select(columns)
    .from(integrationAccount)
    .where(and(eq(integrationAccount.id, id), liveGoogle()))
  return row
}

/**
 * Keeps the account from being disconnected or connected again until the transaction ends, so that what a sync
 * fetched is not saved for an account that is gone. False when that has happened already.
 */
export async function lockGoogleAccount(tx: Tx, id: string, sealedToken: string) {
  const [row] = await tx
    .select({ id: integrationAccount.id })
    .from(integrationAccount)
    .where(and(eq(integrationAccount.id, id), eq(integrationAccount.sealedToken, sealedToken), liveGoogle()))
    .for('share')
  return !!row
}

export const liveGoogleAccounts = (db: Db) => db.select(columns).from(integrationAccount).where(liveGoogle())

/** Another workspace has this address connected. Revoking a token of it would cut that workspace off too. */
export async function googleAccountTaken(db: Db, email: string, workspaceId: string) {
  const [row] = await db
    .select({ id: integrationAccount.id })
    .from(integrationAccount)
    .where(and(eq(integrationAccount.externalId, email), ne(integrationAccount.workspaceId, workspaceId), liveGoogle()))
  return !!row
}

/**
 * Saves the workspace's one Google account, or brings back the row it had for the same address. Any other
 * that was connected is disconnected and returned, so that its grant can be ended.
 */
export async function saveGoogleAccount(
  tx: Tx,
  values: { workspaceId: string; email: string; seal: (id: string) => string },
) {
  const { workspaceId, email } = values
  // Two connections finishing together would otherwise leave two accounts.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`google:${workspaceId}`}))`)
  const previous = await googleAccountOf(tx, workspaceId)
  const replaced = previous && previous.email !== email ? previous : null
  if (replaced) await closeGoogleAccount(tx, workspaceId, replaced.id)
  const [row] = await tx
    .insert(integrationAccount)
    .values({ id: randomUUID(), workspaceId, provider: 'google', externalId: email, name: email, webhookSecret: '' })
    .onConflictDoUpdate({
      target: [integrationAccount.workspaceId, integrationAccount.provider, integrationAccount.externalId],
      set: { disconnectedAt: null, error: null },
    })
    .returning({ id: integrationAccount.id })
  if (!row) throw new Error('account upsert returned no row')
  await tx
    .update(integrationAccount)
    .set({ sealedToken: values.seal(row.id) })
    .where(eq(integrationAccount.id, row.id))
  return { id: row.id, replaced }
}

export async function closeGoogleAccount(db: Db | Tx, workspaceId: string, id: string) {
  await db
    .update(integrationAccount)
    .set({ disconnectedAt: sql`now()`, sealedToken: null, error: null })
    .where(and(eq(integrationAccount.workspaceId, workspaceId), eq(integrationAccount.id, id), liveGoogle()))
}

/** Google no longer accepts the token: it is dropped and the account asks to be connected again. */
export async function markGoogleExpired(db: Db, id: string, sealedToken: string) {
  await db
    .update(integrationAccount)
    .set({ error: 'INVALID_TOKEN', sealedToken: null })
    // Not if it has been connected again meanwhile.
    .where(and(eq(integrationAccount.id, id), eq(integrationAccount.sealedToken, sealedToken), liveGoogle()))
}
