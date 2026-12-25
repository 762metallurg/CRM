// OAuth 2.0 for a web server, with PKCE: https://developers.google.com/identity/protocols/oauth2/web-server
import { createHash, randomBytes } from 'node:crypto'
import { googleScopes } from '@nytka/shared'
import { z } from 'zod'
import type { GoogleConfig } from '../../platform/config.ts'
import { GoogleError, googleRequest } from './http.ts'

export const randomToken = () => randomBytes(32).toString('base64url')
export const challengeOf = (verifier: string) => createHash('sha256').update(verifier).digest('base64url')

export function authorizationUrl(
  config: GoogleConfig,
  request: { redirectUri: string; state: string; verifier: string },
) {
  const url = new URL(config.urls.auth)
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: request.redirectUri,
    response_type: 'code',
    scope: ['openid', 'email', ...Object.values(googleScopes)].join(' '),
    state: request.state,
    code_challenge: challengeOf(request.verifier),
    code_challenge_method: 'S256',
    // A refresh token, and a new one on every connect.
    access_type: 'offline',
    prompt: 'consent',
  }).toString()
  return url.toString()
}

const tokens = z.object({
  access_token: z.string().min(1),
  expires_in: z.number(),
  /** Space-separated, and only what was granted. */
  scope: z.string(),
  refresh_token: z.string().optional(),
  id_token: z.string().optional(),
})

const client = (config: GoogleConfig) => ({ client_id: config.clientId, client_secret: config.clientSecret })

export const exchangeCode = (config: GoogleConfig, code: string, verifier: string, redirectUri: string) =>
  googleRequest(config.urls.token, {
    method: 'POST',
    schema: tokens,
    form: {
      ...client(config),
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
    },
  })

export const refreshAccess = (config: GoogleConfig, refreshToken: string) =>
  googleRequest(config.urls.token, {
    method: 'POST',
    schema: tokens,
    form: { ...client(config), grant_type: 'refresh_token', refresh_token: refreshToken },
  })

/** Ends the whole grant: every token this account gave this app. */
export const revoke = (config: GoogleConfig, token: string) =>
  googleRequest(config.urls.revoke, { method: 'POST', form: { token } })

const claims = z.object({
  iss: z.enum(['https://accounts.google.com', 'accounts.google.com']),
  aud: z.string(),
  exp: z.number(),
  email: z.string().min(3),
  email_verified: z.union([z.boolean(), z.enum(['true', 'false'])]),
})

/**
 * The verified address in an ID token, lower case. Only for a token received from the token endpoint
 * itself: Google says its signature need not be checked then.
 */
export function verifiedEmail(config: GoogleConfig, idToken: string | undefined) {
  let payload: unknown
  try {
    payload = JSON.parse(Buffer.from(idToken?.split('.')[1] ?? '', 'base64url').toString('utf8'))
  } catch {}
  const parsed = claims.safeParse(payload)
  if (!parsed.success || parsed.data.aud !== config.clientId || parsed.data.exp * 1000 <= Date.now()) {
    throw new GoogleError(200, 'invalid_id_token')
  }
  const { email, email_verified } = parsed.data
  return String(email_verified) === 'true' ? email.toLowerCase() : null
}
