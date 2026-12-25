import { randomBytes, randomUUID } from 'node:crypto'
import { TRPCError } from '@trpc/server'
import { and, asc, eq, isNull, sql } from 'drizzle-orm'
import { ProviderError } from '../../integrations/channel.ts'
import type { ServiceContext } from '../../platform/context.ts'
import type { Db } from '../../platform/db.ts'
import type { Messaging } from './runtime.ts'
import { integrationAccount } from './schema.ts'

const live = isNull(integrationAccount.disconnectedAt)

export const listAccounts = (ctx: ServiceContext) =>
  ctx.db
    .select({
      id: integrationAccount.id,
      provider: integrationAccount.provider,
      name: integrationAccount.name,
      error: integrationAccount.error,
      lastMessageAt: integrationAccount.lastMessageAt,
    })
    .from(integrationAccount)
    .where(and(eq(integrationAccount.workspaceId, ctx.workspaceId), live))
    .orderBy(asc(integrationAccount.id))

const refused = (message: string) => new TRPCError({ code: 'BAD_REQUEST', message })

/** Saves the account, or brings back the one this workspace had for the same bot. */
async function saveAccount(
  db: Db,
  values: Pick<
    typeof integrationAccount.$inferInsert,
    'id' | 'workspaceId' | 'provider' | 'externalId' | 'name' | 'webhookSecret'
  >,
  seal: ((id: string) => string) | null,
) {
  try {
    return await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(integrationAccount)
        .values(values)
        .onConflictDoUpdate({
          target: [integrationAccount.workspaceId, integrationAccount.provider, integrationAccount.externalId],
          set: { name: values.name, webhookSecret: values.webhookSecret, disconnectedAt: null, error: null },
        })
        .returning({ id: integrationAccount.id })
      if (!row) throw new Error('account upsert returned no row')
      if (seal)
        await tx
          .update(integrationAccount)
          .set({ sealedToken: seal(row.id) })
          .where(eq(integrationAccount.id, row.id))
      return row
    })
  } catch (error) {
    // The unique index over connected accounts: another workspace has this bot.
    const code = (error as { cause?: { constraint?: string } }).cause?.constraint
    if (code === 'integration_account_live_key') throw refused('BOT_IN_USE')
    throw error
  }
}

export async function connectTelegram(ctx: ServiceContext, messaging: Messaging, token: string) {
  const asProvider = async <T>(work: () => Promise<T>) => {
    try {
      return await work()
    } catch (error) {
      if (error instanceof ProviderError) throw refused(error.code)
      throw error
    }
  }
  const bot = await asProvider(() => messaging.telegram.identify(token))
  const accounts = await ctx.db
    .select({
      id: integrationAccount.id,
      workspaceId: integrationAccount.workspaceId,
      disconnectedAt: integrationAccount.disconnectedAt,
    })
    .from(integrationAccount)
    .where(and(eq(integrationAccount.provider, 'telegram'), eq(integrationAccount.externalId, bot.externalId)))
  // Before anything is changed at Telegram, or the other workspace would stop receiving.
  if (accounts.some((a) => a.workspaceId !== ctx.workspaceId && !a.disconnectedAt)) throw refused('BOT_IN_USE')
  const id = accounts.find((a) => a.workspaceId === ctx.workspaceId)?.id ?? randomUUID()
  const webhookSecret = randomBytes(32).toString('base64url')
  // Telegram first: if it fails, an account that was working is left as it was. A delivery arriving before the
  // row is saved is refused and sent again.
  await asProvider(() =>
    messaging.webhookBase
      ? messaging.telegram.setWebhook(token, `${messaging.webhookBase}/webhooks/telegram/${id}`, webhookSecret)
      : // A bot with a webhook refuses to be polled.
        messaging.telegram.deleteWebhook(token),
  )
  await saveAccount(
    ctx.db,
    { id, workspaceId: ctx.workspaceId, provider: 'telegram', ...bot, webhookSecret },
    (accountId) => messaging.box.seal(token, accountId),
  )
  messaging.accountsChanged()
  return { id }
}

export async function enableSimulator(ctx: ServiceContext) {
  return saveAccount(
    ctx.db,
    {
      id: randomUUID(),
      workspaceId: ctx.workspaceId,
      provider: 'simulator',
      externalId: ctx.workspaceId,
      name: 'simulator',
      webhookSecret: '',
    },
    null,
  )
}

/** Chats stay; the token is deleted. */
export async function disconnect(ctx: ServiceContext, messaging: Messaging, id: string) {
  const [account] = await ctx.db
    .select()
    .from(integrationAccount)
    .where(and(eq(integrationAccount.workspaceId, ctx.workspaceId), eq(integrationAccount.id, id), live))
  // A Google account is disconnected by its own module, which also revokes the grant.
  if (!account || account.provider === 'google') throw new TRPCError({ code: 'NOT_FOUND' })
  if (account.sealedToken) {
    // Tidy but not needed: without the secret its deliveries are refused. A token sealed with another key cannot
    // even be opened, and the account still has to go.
    try {
      await messaging.telegram.deleteWebhook(messaging.box.open(account.sealedToken, account.id))
    } catch {}
  }
  await ctx.db
    .update(integrationAccount)
    .set({ disconnectedAt: sql`now()`, sealedToken: null, error: null })
    .where(and(eq(integrationAccount.workspaceId, ctx.workspaceId), eq(integrationAccount.id, id), live))
  messaging.accountsChanged()
}
