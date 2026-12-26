import { type GoogleConnectResult, type GoogleFeature, googleScopes } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { and, eq } from 'drizzle-orm'
import { exchangeCode, revoke, verifiedEmail } from '../../integrations/google/oauth.ts'
import type { ServiceContext } from '../../platform/context.ts'
import { forgetUpcoming } from '../calendar/index.ts'
import {
  closeGoogleAccount,
  googleAccountOf,
  googleAccountTaken,
  type Messaging,
  saveGoogleAccount,
} from '../messaging/index.ts'
import type { Google } from './runtime.ts'
import { googleAccount } from './schema.ts'

const featuresOf = (scopes: string[]) =>
  Object.fromEntries(
    Object.entries(googleScopes).map(([feature, scope]) => [feature, scopes.includes(scope)]),
  ) as Record<GoogleFeature, boolean>

export async function googleStatus(ctx: ServiceContext, google: Google) {
  const account = await googleAccountOf(ctx.db, ctx.workspaceId)
  const [state] = account
    ? await ctx.db
        .select()
        .from(googleAccount)
        .where(and(eq(googleAccount.workspaceId, ctx.workspaceId), eq(googleAccount.accountId, account.id)))
    : []
  return {
    available: !!google.setup,
    account:
      account && state
        ? {
            id: account.id,
            email: account.email,
            // Also when the address has been taken off the list: connecting again then says so.
            needsReconnect: !account.sealedToken || !google.setup?.config.allowedEmails.has(account.email),
            features: featuresOf(state.scopes),
            mailError: state.mailError,
            calendarError: state.calendarError,
            lastSyncedAt: state.lastSyncedAt,
          }
        : null,
  }
}

/** Ending a grant is best effort: the token is forgotten whatever Google answers. */
async function endGrant(google: Google, token: string) {
  if (!google.setup) return
  try {
    await revoke(google.setup.config, token)
  } catch {
    console.error('Google did not confirm that access was revoked')
  }
}

function openToken(messaging: Messaging, account: { id: string; sealedToken: string | null }) {
  try {
    return account.sealedToken ? messaging.box.open(account.sealedToken, account.id) : null
  } catch {
    return null
  }
}

/** Finishes a connection. Stores nothing unless the result is `connected`. */
export async function connectGoogle(
  ctx: ServiceContext,
  deps: { google: Google; messaging: Messaging },
  grant: { code: string; verifier: string; redirectUri: string },
): Promise<GoogleConnectResult> {
  const { google, messaging } = deps
  if (!google.setup) return 'failed'
  const { config } = google.setup
  const tokens = await exchangeCode(config, grant.code, grant.verifier, grant.redirectUri)
  const granted = tokens.refresh_token ?? tokens.access_token
  let email: string | null
  try {
    email = verifiedEmail(config, tokens.id_token)
  } catch {
    // Whose grant this is cannot be told, so it is only forgotten: it may be one that is in use.
    return 'failed'
  }
  const connected = await googleAccountOf(ctx.db, ctx.workspaceId)
  /**
   * Revoking ends the whole grant, the stored token included. So not for the address already connected here,
   * nor, while one is connected, for an address that was not verified and may be it.
   */
  const refuse = async (result: GoogleConnectResult) => {
    if (!connected || (email && email !== connected.email)) await endGrant(google, granted)
    return result
  }
  if (!email || !config.allowedEmails.has(email)) return refuse('not_allowed')
  // Before anything that revokes: that would cut the other workspace off.
  if (await googleAccountTaken(ctx.db, email, ctx.workspaceId)) return 'in_use'
  const scopes = tokens.scope.split(' ')
  if (!Object.values(featuresOf(scopes)).includes(true)) return refuse('no_access')
  const refreshToken = tokens.refresh_token
  if (!refreshToken) return refuse('failed')

  let saved: Awaited<ReturnType<typeof saveGoogleAccount>>
  try {
    saved = await ctx.db.transaction(async (tx) => {
      const account = await saveGoogleAccount(tx, {
        workspaceId: ctx.workspaceId,
        email,
        seal: (id) => messaging.box.seal(refreshToken, id),
      })
      await tx
        .insert(googleAccount)
        .values({ accountId: account.id, workspaceId: ctx.workspaceId, scopes })
        // Mail goes on where it stopped. The calendar starts over: disconnecting removed upcoming meetings.
        .onConflictDoUpdate({
          target: googleAccount.accountId,
          set: { scopes, calendarCursor: null, mailError: null, calendarError: null },
        })
      return account
    })
  } catch (error) {
    // The unique index over connected accounts: another workspace got there first.
    const constraint = (error as { cause?: { constraint?: string } }).cause?.constraint
    if (constraint === 'integration_account_live_key') return 'in_use'
    throw error
  }
  if (saved.replaced) {
    const old = openToken(messaging, saved.replaced)
    if (old) await endGrant(google, old)
    await forgetUpcoming(ctx.db, ctx.workspaceId, saved.replaced.id)
  }
  // Without the calendar permission nothing would ever correct them again.
  if (!featuresOf(scopes).calendar) await forgetUpcoming(ctx.db, ctx.workspaceId, saved.id)
  try {
    await google.requestSync(saved.id)
  } catch (error) {
    // The account is connected, and the next scheduled run syncs it.
    console.error('Could not queue the first Google sync:', error instanceof Error ? error.message : error)
  }
  return 'connected'
}

/** Copied mail and past meetings stay; the token is revoked and deleted. */
export async function disconnectGoogle(ctx: ServiceContext, deps: { google: Google; messaging: Messaging }) {
  const account = await googleAccountOf(ctx.db, ctx.workspaceId)
  if (!account) throw new TRPCError({ code: 'NOT_FOUND' })
  const token = openToken(deps.messaging, account)
  if (token) await endGrant(deps.google, token)
  await closeGoogleAccount(ctx.db, ctx.workspaceId, account.id)
  await forgetUpcoming(ctx.db, ctx.workspaceId, account.id)
}
