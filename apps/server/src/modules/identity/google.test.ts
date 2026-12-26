import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../../app.ts'
import { loadConfig } from '../../platform/config.ts'
import { createDb } from '../../platform/db.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { type Consent, createFakeGoogle, fakeClient } from '../../test/fake-google.ts'
import { accountName } from './google.ts'
import { account, user } from './schema.ts'

const db = createDb(testDatabaseUrl())
const fake = createFakeGoogle()
const appUrl = 'http://crm.example'
const log: string[] = []
let app: Awaited<ReturnType<typeof buildApp>>
let config: ReturnType<typeof loadConfig>

beforeAll(async () => {
  config = loadConfig({
    APP_URL: appUrl,
    GOOGLE_CLIENT_ID: fakeClient.id,
    GOOGLE_CLIENT_SECRET: fakeClient.secret,
    GOOGLE_API_URL: await fake.listen(),
  })
  app = await buildApp(db, config, { logStream: { write: (line) => log.push(line) } })
})

afterAll(async () => {
  await app.close()
  fake.close()
  await db.$client.end()
})

const newEmail = () => `${randomUUID()}@gmail.example`
const jar = (response: { cookies: { name: string; value: string }[] }) =>
  response.cookies.map((c) => `${c.name}=${c.value}`).join('; ')

const post = (url: string, payload: object, headers: Record<string, string> = {}) =>
  app.inject({ method: 'POST', url, headers: { origin: appUrl, ...headers }, payload })

const signUp = (email: string) => post('/api/auth/sign-up/email', { name: 'Олексій', email, password: 'correct-horse' })

/** What the button on the sign-in page sends. */
const begin = (extra: object = {}, headers: Record<string, string> = {}) =>
  post(
    '/api/auth/sign-in/social',
    {
      provider: 'google',
      callbackURL: `${appUrl}/invite/abc_-1`,
      errorCallbackURL: `${appUrl}/login?redirect=%2Finvite%2Fabc_-1`,
      ...extra,
    },
    headers,
  )

const usersWith = (email: string) => db.select().from(user).where(eq(user.email, email.toLowerCase()))
const accountsOf = (userId: string) => db.select().from(account).where(eq(account.userId, userId))

/** Follows Google's redirect back, as the browser would. */
async function comeBack(url: string, cookie: string) {
  const { pathname, search } = new URL(url)
  return app.inject({ url: `${pathname}${search}`, headers: { cookie } })
}

/** The whole round trip through the consent screen. */
async function signIn(consent: Consent) {
  const started = await begin()
  expect(started.statusCode, started.body).toBe(200)
  const response = await comeBack(fake.approve(started.json().url, consent), jar(started))
  const session = response.cookies.find((c) => c.name.endsWith('session_token') && c.value)
  return {
    response,
    location: response.headers.location as string,
    session: session && `${session.name}=${session.value}`,
  }
}

const me = async (cookie: string) =>
  (await app.inject({ url: '/trpc/identity.me', headers: { cookie } })).json().result.data

describe('signing in with Google', () => {
  it('is offered only where the client is set up', async () => {
    expect((await app.inject({ url: '/api/sign-in-options' })).json()).toEqual({ google: true })
    const without = await buildApp(db, loadConfig({ APP_URL: appUrl }))
    expect((await without.inject({ url: '/api/sign-in-options' })).json()).toEqual({ google: false })
    const refused = await without.inject({
      method: 'POST',
      url: '/api/auth/sign-in/social',
      headers: { origin: appUrl },
      payload: { provider: 'google' },
    })
    expect(refused.statusCode).toBe(404)
    await without.close()
  })

  it('asks Google for nothing but who the person is', async () => {
    const url = new URL((await begin()).json().url)
    expect(url.searchParams.get('scope')?.split(' ').sort()).toEqual(['email', 'openid', 'profile'])
    expect(url.searchParams.get('redirect_uri')).toBe(`${appUrl}/api/auth/callback/google`)
    expect(url.searchParams.get('code_challenge_method')).toBe('S256')
    expect(url.searchParams.get('prompt')).toBe('select_account')
    expect(url.searchParams.has('include_granted_scopes')).toBe(false)
    expect(url.searchParams.has('access_type')).toBe(false)
  })

  it('creates the person with a workspace of their own and returns them to where they started', async () => {
    const email = newEmail()
    const first = await signIn({ email, name: 'Марія Коваль' })
    expect(first.location).toBe(`${appUrl}/invite/abc_-1`)
    expect(await me(first.session ?? '')).toMatchObject({
      user: { email, name: 'Марія Коваль' },
      workspace: { name: 'Марія Коваль' },
      role: 'owner',
    })
    const [created] = await usersWith(email)
    expect(created).toMatchObject({ emailVerified: true, image: null })
    const workspace = (await me(first.session ?? '')).workspace.id

    const again = await signIn({ email, name: 'Інше ім’я' })
    expect((await me(again.session ?? '')).workspace.id).toBe(workspace)
    expect(await accountsOf(created?.id ?? '')).toEqual([
      expect.objectContaining({ providerId: 'google', accessToken: null, refreshToken: null, idToken: null }),
    ])
  })

  it('never joins a Google sign-in to a password account, whoever made it', async () => {
    const email = newEmail()
    // Anyone can do this with someone else's address: sign-up does not prove who owns it.
    const squatter = await signUp(email)
    expect(squatter.statusCode).toBe(200)

    const owner = await signIn({ email: email.toUpperCase() })
    expect(owner.location).toBe(`${appUrl}/login?redirect=%2Finvite%2Fabc_-1&error=account_not_linked`)
    expect(owner.session).toBeUndefined()
    const [kept] = await usersWith(email)
    expect(kept?.emailVerified).toBe(false)
    expect((await accountsOf(kept?.id ?? '')).map((row) => row.providerId)).toEqual(['credential'])

    // Signed in with the password, there is still no way to attach Google.
    const link = await post('/api/auth/link-social', { provider: 'google' }, { cookie: jar(squatter) })
    expect(link.statusCode).toBe(404)
  })

  it('cannot have a password added to a Google account by signing up with its address', async () => {
    const email = newEmail()
    await signIn({ email })
    expect((await signUp(email)).statusCode).toBe(422)
    const [created] = await usersWith(email)
    expect((await accountsOf(created?.id ?? '')).map((row) => row.providerId)).toEqual(['google'])
    const guess = await post('/api/auth/sign-in/email', { email, password: 'correct-horse' })
    expect(guess.statusCode).toBe(401)
  })

  it('refuses an address Google has not confirmed', async () => {
    const email = newEmail()
    const result = await signIn({ email, verified: false })
    expect(result.location).toContain('error=email_not_verified')
    expect(result.session).toBeUndefined()
    expect(await usersWith(email)).toEqual([])
  })

  it('accepts any name Google has, or none', async () => {
    for (const name of [undefined, '   ', 'я'.repeat(300)]) {
      const email = newEmail()
      expect((await signIn({ email, name })).session).toBeDefined()
      const [created] = await usersWith(email)
      expect(created?.name.length).toBeGreaterThan(0)
      expect(created?.name.length).toBeLessThanOrEqual(100)
    }
    expect(accountName(`${'a'.repeat(99)}😀`, 'a@b.example')).toBe(`${'a'.repeat(99)}�`)
  })

  it('returns to the sign-in page when the person says no', async () => {
    const started = await begin()
    const state = new URL(started.json().url).searchParams.get('state')
    const response = await comeBack(
      `${appUrl}/api/auth/callback/google?error=access_denied&state=${state}`,
      jar(started),
    )
    expect(response.headers.location).toContain('/login?redirect=%2Finvite%2Fabc_-1&error=access_denied')
  })

  it('works only in the browser that started it, and keeps the code out of the log', async () => {
    const started = await begin()
    const email = newEmail()
    const url = fake.approve(started.json().url, { email })
    const code = new URL(url).searchParams.get('code') ?? ''

    const elsewhere = await comeBack(url, '')
    expect(elsewhere.headers.location).toContain('error=state_mismatch')
    expect(await usersWith(email)).toEqual([])
    expect(log.join('')).not.toContain(code)
    // Request lines are only written in production.
    const lines: string[] = []
    const live = await buildApp(db, { ...config, production: true }, { logStream: { write: (l) => lines.push(l) } })
    await live.inject({ url: `/api/auth/callback/google?code=${code}` })
    await live.close()
    expect(lines.join('')).toContain('/api/auth/callback/google')
    expect(lines.join('')).not.toContain(code)
  })

  it('takes no scopes, parameters or ID token from the browser', async () => {
    const gmail = 'https://www.googleapis.com/auth/gmail.readonly'
    expect((await begin({ scopes: [gmail] })).statusCode).toBe(400)
    expect((await begin({ additionalParams: { access_type: 'offline' } })).statusCode).toBe(400)
    expect((await begin({ idToken: { token: 'e30.e30.x' } })).statusCode).toBe(404)
  })

  it('refuses other sites, both as the caller and as the place to return to', async () => {
    const cookie = jar(await signUp(newEmail()))
    expect((await begin({}, { origin: 'https://evil.example', cookie })).statusCode).toBe(403)
    expect((await begin({ callbackURL: 'https://evil.example/' })).statusCode).toBe(403)
    expect((await begin({ errorCallbackURL: '//evil.example' })).statusCode).toBe(403)
  })
})
