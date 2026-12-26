// Stands in for every Google host: sign-in, tokens, Gmail and Calendar. Unit tests start it in their own
// process; browser tests run `node fake-google.ts <port>` and say who is signing in with a cookie.
import { createHash, randomUUID } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { type FakeCalendar, type FakeEvent, fakeCalendar } from './fake-calendar.ts'
import { type FakeMailbox, fakeGmail } from './fake-gmail.ts'

export const fakeClient = { id: 'fake-client-id', secret: 'fake-client-secret' }

export interface Consent {
  email: string
  verified?: boolean
  /** The name on the Google account. */
  name?: string
  /** What the person allows of what was asked. Everything when not given. */
  scopes?: string[]
  /** Faults: an ID token that does not check out, and no refresh token. */
  badIdToken?: boolean
  noRefreshToken?: boolean
}

interface Grant {
  email: string
  name?: string
  verified: boolean
  scope: string
  revoked: boolean
  badIdToken?: boolean
  noRefreshToken?: boolean
}

export function createFakeGoogle() {
  const codes = new Map<string, Grant & { challenge: string; redirectUri: string }>()
  /** Access and refresh tokens, each pointing at the grant it came from. */
  const refreshTokens = new Map<string, Grant>()
  const accessTokens = new Map<string, Grant>()
  const revoked: string[] = []
  const calls: string[] = []
  const mailboxes = new Map<string, FakeMailbox & FakeCalendar>()

  /** The mail and calendar of one address. */
  function account(email: string) {
    let found = mailboxes.get(email)
    if (!found) {
      found = { mail: [], sent: [], events: [] }
      mailboxes.set(email, found)
    }
    return found
  }

  /** What the consent screen does: from the address the app sent the browser to, to the one it returns to. */
  function approve(authorizationUrl: string, consent: Consent) {
    const asked = new URL(authorizationUrl, 'http://fake').searchParams
    const code = randomUUID()
    const redirectUri = asked.get('redirect_uri') ?? ''
    codes.set(code, {
      email: consent.email,
      name: consent.name,
      verified: consent.verified ?? true,
      scope: ['openid', ...(consent.scopes ?? (asked.get('scope') ?? '').split(' ').slice(1))].join(' '),
      revoked: false,
      badIdToken: consent.badIdToken,
      noRefreshToken: consent.noRefreshToken,
      challenge: asked.get('code_challenge') ?? '',
      redirectUri,
    })
    const back = new URL(redirectUri)
    back.search = new URLSearchParams({ code, state: asked.get('state') ?? '' }).toString()
    return back.toString()
  }

  /** As the person taking the access away in their Google account. */
  function revokeAccess(email: string) {
    for (const grant of [...refreshTokens.values(), ...accessTokens.values()]) {
      if (grant.email === email) grant.revoked = true
    }
  }

  function tokens(grant: Grant, withRefresh: boolean) {
    const access = `access-${randomUUID()}`
    accessTokens.set(access, grant)
    const refresh = withRefresh && !grant.noRefreshToken ? `refresh-${randomUUID()}` : undefined
    if (refresh) refreshTokens.set(refresh, grant)
    const claims = {
      iss: 'https://accounts.google.com',
      aud: grant.badIdToken ? 'another-app' : fakeClient.id,
      exp: Math.floor(Date.now() / 1000) + 3600,
      sub: grant.email,
      email: grant.email,
      email_verified: grant.verified,
      name: grant.name,
    }
    const idToken = `e30.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`
    return {
      access_token: access,
      expires_in: 3599,
      token_type: 'Bearer',
      scope: grant.scope,
      refresh_token: refresh,
      id_token: idToken,
    }
  }

  function token(form: URLSearchParams): [number, object] {
    if (form.get('client_id') !== fakeClient.id || form.get('client_secret') !== fakeClient.secret) {
      return [401, { error: 'invalid_client' }]
    }
    if (form.get('grant_type') === 'refresh_token') {
      const grant = refreshTokens.get(form.get('refresh_token') ?? '')
      return grant && !grant.revoked ? [200, tokens(grant, false)] : [400, { error: 'invalid_grant' }]
    }
    const code = form.get('code') ?? ''
    const grant = codes.get(code)
    codes.delete(code)
    const challenge = createHash('sha256')
      .update(form.get('code_verifier') ?? '')
      .digest('base64url')
    if (!grant || grant.challenge !== challenge || grant.redirectUri !== form.get('redirect_uri')) {
      return [400, { error: 'invalid_grant' }]
    }
    return [200, tokens(grant, true)]
  }

  function handle(request: IncomingMessage, response: ServerResponse, body: string) {
    const url = new URL(request.url ?? '/', 'http://fake')
    const method = request.method ?? 'GET'
    calls.push(`${method} ${url.pathname}`)
    const answer = (status: number, data: object) => {
      response.writeHead(status, { 'content-type': 'application/json' })
      response.end(JSON.stringify(data))
    }
    if (url.pathname === '/health') return answer(200, { ok: true })
    // The browser tests run this in a process of its own and put meetings in a calendar through it.
    if (url.pathname === '/test/events') {
      account(url.searchParams.get('email') ?? '').events = JSON.parse(body) as FakeEvent[]
      return answer(200, {})
    }
    if (url.pathname === '/o/oauth2/v2/auth') {
      // The browser tests say who is signing in: a cookie `fake_google` holding a `Consent` as base64url JSON.
      const cookie = /(?:^|;\s*)fake_google=([\w-]+)/.exec(request.headers.cookie ?? '')?.[1]
      if (!cookie) return answer(400, { error: 'no fake_google cookie' })
      const consent = JSON.parse(Buffer.from(cookie, 'base64url').toString('utf8')) as Consent
      response.writeHead(302, { location: approve(url.toString(), consent) })
      return response.end()
    }
    if (url.pathname === '/token') return answer(...token(new URLSearchParams(body)))
    if (url.pathname === '/revoke') {
      const given = new URLSearchParams(body).get('token') ?? ''
      const grant = refreshTokens.get(given) ?? accessTokens.get(given)
      if (!grant) return answer(400, { error: 'invalid_token' })
      revoked.push(grant.email)
      revokeAccess(grant.email)
      return answer(200, {})
    }
    const grant = accessTokens.get(request.headers.authorization?.replace('Bearer ', '') ?? '')
    if (!grant || grant.revoked) return answer(401, { error: { code: 401, status: 'UNAUTHENTICATED' } })
    const box = account(grant.email)
    const gmail = /^\/gmail\/v1\/users\/me(\/.*)$/.exec(url.pathname)?.[1]
    const calendar = /^\/calendar\/v3(\/.*)$/.exec(url.pathname)?.[1]
    const result = gmail
      ? fakeGmail(box, method, gmail, url, body)
      : calendar
        ? fakeCalendar(box, method, calendar, url)
        : null
    if (!result) return answer(404, { error: { code: 404, status: 'NOT_FOUND' } })
    if ('status' in result && result.status) return answer(result.status, { error: { code: result.status } })
    answer(200, result)
  }

  const server = createServer((request, response) => {
    let body = ''
    request.on('data', (chunk) => {
      body += chunk
    })
    request.on('end', () => handle(request, response, body))
  })

  return {
    account,
    approve,
    revokeAccess,
    /** The addresses whose grant the app ended. */
    revoked,
    calls,
    async listen(port: number = 0) {
      await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve))
      return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
    },
    close: () => server.close(),
  }
}

if (import.meta.main) await createFakeGoogle().listen(Number(process.argv[2]))
