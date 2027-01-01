// The two plain routes of connecting: to Google, and back from it.
import type { GoogleConnectResult, WorkspaceRole } from '@nytka/shared'
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { authorizationUrl, randomToken } from '../../integrations/google/oauth.ts'
import type { Config } from '../../platform/config.ts'
import { sameSecret } from '../../platform/crypto.ts'
import type { Db } from '../../platform/db.ts'
import type { Messaging } from '../messaging/index.ts'
import { connectGoogle } from './account.ts'
import type { Google } from './runtime.ts'

export const googleCallbackPath = '/oauth/google/callback'

const cookieName = 'nytka_google_oauth'
const cookieSeconds = 600

/** What was asked for, and by whom. Sealed into a cookie, so only this server can have written it. */
const pending = z.object({
  state: z.string(),
  verifier: z.string(),
  userId: z.string(),
  workspaceId: z.string(),
  until: z.number(),
})

export interface OAuthSession {
  userId: string
  workspaceId: string
  role: WorkspaceRole
  demo: boolean
}

export function googleRoutes(
  app: FastifyInstance,
  deps: {
    db: Db
    config: Config
    google: Google
    messaging: Messaging
    sessionOf(request: FastifyRequest): Promise<OAuthSession | null>
  },
) {
  const { db, config, google, messaging, sessionOf } = deps
  const redirectUri = new URL(googleCallbackPath, config.appUrl).toString()
  const secure = config.appUrl.startsWith('https://') ? '; Secure' : ''
  // Lax: the cookie has to come back with Google's redirect, which starts on another site.
  const cookie = (value: string, seconds: number) =>
    `${cookieName}=${value}; Path=/oauth/google; Max-Age=${seconds}; HttpOnly; SameSite=Lax${secure}`

  const finish = (reply: FastifyReply, result: GoogleConnectResult) =>
    reply.redirect(`/settings?section=integrations&google=${result}`)

  function readPending(request: FastifyRequest) {
    const sealed = request.headers.cookie
      ?.split(';')
      .map((part) => part.trim())
      .find((part) => part.startsWith(`${cookieName}=`))
      ?.slice(cookieName.length + 1)
    if (!sealed) return null
    try {
      const value = pending.parse(JSON.parse(messaging.box.open(sealed, cookieName)))
      return value.until > Date.now() ? value : null
    } catch {
      return null
    }
  }

  app.get('/oauth/google/start', async (request, reply) => {
    reply.header('cache-control', 'no-store')
    const session = await sessionOf(request)
    if (!session) return reply.redirect('/')
    if (session.role !== 'owner' || session.demo) return finish(reply, 'forbidden')
    if (!google.setup) return finish(reply, 'failed')
    const state = randomToken()
    const verifier = randomToken()
    const { userId, workspaceId } = session
    const sealed = messaging.box.seal(
      JSON.stringify({ state, verifier, userId, workspaceId, until: Date.now() + cookieSeconds * 1000 }),
      cookieName,
    )
    reply.header('set-cookie', cookie(sealed, cookieSeconds))
    return reply.redirect(authorizationUrl(google.setup.config, { redirectUri, state, verifier }))
  })

  app.get<{ Querystring: Record<string, unknown> }>(googleCallbackPath, async (request, reply) => {
    reply.header('cache-control', 'no-store')
    const session = await sessionOf(request)
    if (!session) return reply.redirect('/')
    const asked = readPending(request)
    reply.header('set-cookie', cookie('', 0))
    const { state, code, error } = request.query
    // The same person, in the same workspace, who started it, and in the same browser.
    if (
      !asked ||
      !sameSecret(state, asked.state) ||
      asked.userId !== session.userId ||
      asked.workspaceId !== session.workspaceId
    ) {
      return finish(reply, 'expired')
    }
    if (session.role !== 'owner') return finish(reply, 'forbidden')
    if (error !== undefined || typeof code !== 'string') {
      return finish(reply, error === 'access_denied' ? 'denied' : 'failed')
    }
    try {
      const ctx = { db, workspaceId: session.workspaceId, userId: session.userId, role: session.role }
      const grant = { code, verifier: asked.verifier, redirectUri }
      return finish(reply, await connectGoogle(ctx, { google, messaging }, grant))
    } catch (failure) {
      // A `GoogleError` carries a status and a short reason, never the code or a token.
      app.log.error({ reason: failure instanceof Error ? failure.message : 'unknown' }, 'Google connect failed')
      return finish(reply, 'failed')
    }
  })
}
