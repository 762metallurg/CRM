import { randomUUID } from 'node:crypto'
import { googleScopes } from '@nytka/shared'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../../app.ts'
import { loadConfig } from '../../platform/config.ts'
import { createDb } from '../../platform/db.ts'
import { startJobs } from '../../platform/jobs.ts'
import { createCallerFactory } from '../../platform/trpc.ts'
import { appRouter } from '../../router.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { type Consent, createFakeGoogle, fakeClient } from '../../test/fake-google.ts'
import { ensureMembership, membership, user } from '../identity/index.ts'
import { workspace } from '../identity/schema.ts'
import { createMessaging, googleAccountById } from '../messaging/index.ts'
import { createGoogle } from './runtime.ts'
import { syncAccount } from './sync.ts'

const db = createDb(testDatabaseUrl())
const fake = createFakeGoogle()
let fakeUrl: string
beforeAll(async () => {
  fakeUrl = await fake.listen()
})
afterAll(async () => {
  fake.close()
  await db.$client.end()
})

const appUrl = 'http://crm.example'
const newEmail = () => `${randomUUID()}@gmail.example`

const configFor = (allowed: string[], extra: Record<string, string> = {}) =>
  loadConfig({
    APP_URL: appUrl,
    GOOGLE_CLIENT_ID: fakeClient.id,
    GOOGLE_CLIENT_SECRET: fakeClient.secret,
    GOOGLE_ALLOWED_EMAILS: allowed.join(', '),
    GOOGLE_API_URL: fakeUrl,
    ...extra,
  })

/** The app with a signed-in owner, and the steps of connecting as their browser would take them. */
async function setUp(allowed = [newEmail()], extra: Record<string, string> = {}, log: string[] = []) {
  const config = configFor(allowed, extra)
  const messaging = createMessaging(config)
  const google = createGoogle(db, config, messaging)
  const synced: string[] = []
  google.requestSync = async (id) => {
    synced.push(id)
  }
  const app = await buildApp(db, config, { messaging, google, logStream: { write: (line) => log.push(line) } })

  const email = `${randomUUID()}@example.com`
  const signUp = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    headers: { origin: appUrl },
    payload: { name: 'Олексій', email, password: 'correct-horse' },
  })
  const session = signUp.cookies.map((c) => `${c.name}=${c.value}`).join('; ')
  const [row] = await db.select().from(user).where(eq(user.email, email))
  if (!row) throw new Error('sign-up failed')
  const owner = await ensureMembership(db, row)
  const api = createCallerFactory(appRouter)({ db, messaging, google, user: row, membership: owner })

  async function start() {
    const response = await app.inject({ url: '/oauth/google/start', headers: { cookie: session } })
    const cookie = response.cookies.find((c) => c.name === 'nytka_google_oauth')
    return { response, location: response.headers.location as string, cookie: `${cookie?.name}=${cookie?.value}` }
  }
  const back = (url: string, cookie: string) =>
    app.inject({
      url: `${new URL(url).pathname}${new URL(url).search}`,
      headers: { cookie: `${session}; ${cookie}` },
    })
  /** The whole flow; returns the result the settings page is given. */
  async function connect(consent: Consent) {
    const { location, cookie } = await start()
    const response = await back(fake.approve(location, consent), cookie)
    return new URL(response.headers.location as string, appUrl).searchParams.get('google')
  }

  const workspaceId = owner.workspaceId
  return { app, api, config, google, messaging, synced, session, workspaceId, userId: row.id, start, back, connect }
}

const stored = (workspaceId: string) =>
  db.$client.query(
    `select a.external_id, a.sealed_token, a.error, a.disconnected_at from integration_account a
     where a.workspace_id = $1 and a.provider = 'google'`,
    [workspaceId],
  )

describe('connecting', () => {
  it('is off without the settings, and with an empty list of addresses', async () => {
    expect(loadConfig({}).google).toBeNull()
    expect(configFor([]).google).toBeNull()
    const { api, start } = await setUp([])
    expect((await start()).location).toBe('/settings?section=integrations&google=failed')
    expect(await api.google.status()).toEqual({ available: false, account: null })
  })

  it('asks Google for offline access with PKCE and state, and keeps the token sealed', async () => {
    const email = newEmail()
    const { api, google, synced, workspaceId, start, back } = await setUp([email.toUpperCase()])
    const { location, cookie, response } = await start()
    const asked = new URL(location)
    expect(asked.pathname).toBe('/o/oauth2/v2/auth')
    expect(Object.fromEntries(asked.searchParams)).toMatchObject({
      redirect_uri: 'http://crm.example/oauth/google/callback',
      access_type: 'offline',
      prompt: 'consent',
      code_challenge_method: 'S256',
      scope: `openid email ${Object.values(googleScopes).join(' ')}`,
    })
    expect(response.headers['set-cookie']).toContain('HttpOnly; SameSite=Lax')

    const returned = await back(fake.approve(location, { email }), cookie)
    expect(returned.headers.location).toBe('/settings?section=integrations&google=connected')
    const { account } = await api.google.status()
    expect(account).toMatchObject({
      email,
      needsReconnect: false,
      features: { mailRead: true, mailSend: true, calendar: true },
    })
    expect(synced).toEqual([account?.id])
    const [row] = (await stored(workspaceId)).rows
    expect(row.sealed_token).toBeTruthy()
    expect(row.sealed_token).not.toContain('refresh-')
    expect(await google.accessToken(account?.id as string)).toMatch(/^access-/)
  })

  it('refuses a wrong state, a lost cookie and another person’s, without asking for a token', async () => {
    const email = newEmail()
    const mine = await setUp([email])
    const theirs = await setUp([email])
    const { location, cookie } = await mine.start()
    const good = fake.approve(location, { email })
    const wrong = new URL(good)
    wrong.searchParams.set('state', 'another')
    const before = fake.calls.length
    for (const response of [
      await mine.back(wrong.toString(), cookie),
      await mine.back(good, ''),
      await mine.back(good, 'nytka_google_oauth=made-up'),
      await theirs.back(good, cookie),
    ]) {
      expect(response.headers.location).toBe('/settings?section=integrations&google=expired')
    }
    expect(fake.calls.length).toBe(before)
    expect((await stored(mine.workspaceId)).rows).toEqual([])
    expect((await stored(theirs.workspaceId)).rows).toEqual([])
  })

  it('revokes and stores nothing for an address that is not listed or not verified', async () => {
    const listed = newEmail()
    const { workspaceId, connect } = await setUp([listed])
    const stranger = newEmail()
    expect(await connect({ email: stranger })).toBe('not_allowed')
    expect(await connect({ email: listed, verified: false })).toBe('not_allowed')
    expect(fake.revoked).toEqual(expect.arrayContaining([stranger, listed]))
    expect((await stored(workspaceId)).rows).toEqual([])
  })

  it('keeps what was granted of a partial consent, and nothing when nothing useful was', async () => {
    const email = newEmail()
    const { api, google, messaging, workspaceId, connect } = await setUp([email])
    expect(await connect({ email, scopes: ['email'] })).toBe('no_access')
    expect(fake.revoked).toContain(email)
    expect((await stored(workspaceId)).rows).toEqual([])

    expect(await connect({ email, scopes: [googleScopes.calendar] })).toBe('connected')
    const { account } = await api.google.status()
    expect(account?.features).toEqual({ mailRead: false, mailSend: false, calendar: true })
    const calls = fake.calls.length
    await syncAccount(db, { google, messaging }, account?.id as string)
    expect(fake.calls.slice(calls).filter((call) => call.includes('/gmail/'))).toEqual([])
    expect((await api.google.status()).account?.lastSyncedAt).toBeInstanceOf(Date)
  })

  it('counts as connected when the first sync cannot be queued', async () => {
    const email = newEmail()
    const { api, google, connect } = await setUp([email])
    google.requestSync = async () => {
      throw new Error('queue down')
    }
    expect(await connect({ email })).toBe('connected')
    expect((await api.google.status()).account?.email).toBe(email)
  })

  it('says when the person declines', async () => {
    const { start, back, workspaceId } = await setUp()
    const { location, cookie } = await start()
    const state = new URL(location).searchParams.get('state')
    const response = await back(`${appUrl}/oauth/google/callback?error=access_denied&state=${state}`, cookie)
    expect(response.headers.location).toBe('/settings?section=integrations&google=denied')
    expect((await stored(workspaceId)).rows).toEqual([])
  })

  it('never writes the code to the log', async () => {
    const email = newEmail()
    const log: string[] = []
    const production = { NODE_ENV: 'production', BETTER_AUTH_SECRET: 'x'.repeat(32) }
    const { start, back } = await setUp([email], production, log)
    const { location, cookie } = await start()
    const url = fake.approve(location, { email })
    await back(url, cookie)
    const all = log.join('')
    expect(all).toContain('/oauth/google/callback')
    expect(all).not.toContain(new URL(url).searchParams.get('code'))
    expect(all).not.toMatch(/refresh-|access-/)
  })
})

describe('a connected account', () => {
  it('asks to be connected again once the access is taken away', async () => {
    const email = newEmail()
    const { api, google, messaging, workspaceId, connect } = await setUp([email])
    await connect({ email })
    const id = (await api.google.status()).account?.id as string
    fake.revokeAccess(email)
    await expect(google.accessToken(id, { fresh: true })).rejects.toMatchObject({ code: 'INVALID_TOKEN' })
    expect((await api.google.status()).account).toMatchObject({ needsReconnect: true })
    expect((await stored(workspaceId)).rows[0]).toMatchObject({ sealed_token: null, error: 'INVALID_TOKEN' })
    // The job leaves it alone.
    const calls = fake.calls.length
    await syncAccount(db, { google, messaging }, id)
    expect(fake.calls.length).toBe(calls)

    expect(await connect({ email })).toBe('connected')
    expect((await api.google.status()).account).toMatchObject({ id, needsReconnect: false })
  })

  it('survives a reconnect of the same address that is refused or fails', async () => {
    const email = newEmail()
    const { api, google, config, connect } = await setUp([email])
    await connect({ email })
    const id = (await api.google.status()).account?.id as string
    const stillWorks = async () => {
      expect(fake.revoked).not.toContain(email)
      await expect(google.accessToken(id, { fresh: true })).resolves.toMatch(/^access-/)
    }
    expect(await connect({ email, scopes: ['email'] })).toBe('no_access')
    await stillWorks()
    expect(await connect({ email, noRefreshToken: true })).toBe('failed')
    await stillWorks()
    expect(await connect({ email, verified: false })).toBe('not_allowed')
    await stillWorks()
    expect(await connect({ email, badIdToken: true })).toBe('failed')
    await stillWorks()
    // Taken off the list and put back: the token is still there to use.
    const allowed = config.google?.allowedEmails as Set<string>
    allowed.delete(email)
    expect(await connect({ email })).toBe('not_allowed')
    allowed.add(email)
    await stillWorks()
  })

  it('leaves the connected one alone when another address is refused', async () => {
    const [email, stranger] = [newEmail(), newEmail()]
    const { api, google, connect } = await setUp([email])
    await connect({ email })
    const id = (await api.google.status()).account?.id as string
    expect(await connect({ email: stranger })).toBe('not_allowed')
    expect(fake.revoked).toContain(stranger)
    await expect(google.accessToken(id, { fresh: true })).resolves.toMatch(/^access-/)
  })

  it('stops working once its address is taken off the list', async () => {
    const email = newEmail()
    const { api, connect } = await setUp([email])
    await connect({ email })
    const id = (await api.google.status()).account?.id as string
    const narrowed = configFor([newEmail()])
    const google = createGoogle(db, narrowed, createMessaging(narrowed))
    await expect(google.accessToken(id)).rejects.toMatchObject({ code: 'BLOCKED' })
    const messaging = createMessaging(narrowed)
    const calls = fake.calls.length
    await syncAccount(db, { google: createGoogle(db, narrowed, messaging), messaging }, id)
    expect(fake.calls.length).toBe(calls)
  })

  it('is revoked and forgotten on disconnect, which the chat accounts’ procedure cannot do', async () => {
    const email = newEmail()
    const { api, workspaceId, connect } = await setUp([email])
    await connect({ email })
    const id = (await api.google.status()).account?.id as string
    await expect(api.integrations.disconnect({ id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await api.google.disconnect()
    expect(fake.revoked).toContain(email)
    expect((await api.google.status()).account).toBeNull()
    expect((await stored(workspaceId)).rows[0]).toMatchObject({ sealed_token: null })
    await expect(api.google.syncNow()).rejects.toMatchObject({ code: 'NOT_FOUND' })
  })

  it('gives way to another address, ending the old grant', async () => {
    const [first, second] = [newEmail(), newEmail()]
    const { api, workspaceId, connect } = await setUp([first, second])
    await connect({ email: first })
    await connect({ email: second })
    expect((await api.google.status()).account?.email).toBe(second)
    expect(fake.revoked).toContain(first)
    const live = (await stored(workspaceId)).rows.filter((row) => !row.disconnected_at)
    expect(live.map((row) => row.external_id)).toEqual([second])
  })

  it('belongs to one workspace, which others can neither see nor cut off', async () => {
    const email = newEmail()
    const mine = await setUp([email])
    const theirs = await setUp([email])
    await mine.connect({ email })
    const id = (await mine.api.google.status()).account?.id as string
    expect((await theirs.api.google.status()).account).toBeNull()
    await expect(theirs.api.google.disconnect()).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(theirs.api.google.syncNow()).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(await theirs.connect({ email })).toBe('in_use')
    expect(fake.revoked).not.toContain(email)
    await expect(mine.google.accessToken(id, { fresh: true })).resolves.toMatch(/^access-/)
    expect((await googleAccountById(db, id))?.workspaceId).toBe(mine.workspaceId)
  })

  it('can only be connected and disconnected by the owner, and seen by members', async () => {
    const email = newEmail()
    const { app, google, messaging, workspaceId, connect } = await setUp([email])
    await connect({ email })
    const other = await setUp([email])
    // One workspace per person: move them into the first one as a member.
    await db.update(membership).set({ workspaceId, role: 'member' }).where(eq(membership.userId, other.userId))
    // Left with nobody in it, which other tests take for a fault.
    await db.delete(workspace).where(eq(workspace.id, other.workspaceId))
    const [row] = await db.select().from(user).where(eq(user.id, other.userId))
    if (!row) throw new Error('user missing')
    const member = createCallerFactory(appRouter)({
      db,
      messaging,
      google,
      user: row,
      membership: await ensureMembership(db, row),
    })
    expect((await member.google.status()).account?.email).toBe(email)
    await expect(member.google.disconnect()).rejects.toMatchObject({ code: 'FORBIDDEN' })
    const response = await app.inject({ url: '/oauth/google/start', headers: { cookie: other.session } })
    expect(response.headers.location).toBe('/settings?section=integrations&google=forbidden')
  })
})

it('never runs two syncs of one account at once', async () => {
  const id = randomUUID()
  const runs: string[] = []
  let finish = () => {}
  const held = new Promise<void>((resolve) => {
    finish = resolve
  })
  const queue = await startJobs(testDatabaseUrl(), async () => {}, {
    everyMinutes: 2,
    accounts: async () => [],
    async run(accountId) {
      if (accountId !== id) return
      runs.push(accountId)
      await held
    },
  })
  try {
    await queue.requestSync(id)
    await queue.requestSync(id)
    await expect.poll(() => runs.length, { timeout: 10_000 }).toBe(1)
    await queue.requestSync(id)
    const { rows } = await db.$client.query(
      `select count(*)::int as n from pgboss.job where name = 'google.sync' and singleton_key = $1`,
      [id],
    )
    expect(rows[0].n).toBe(1)
  } finally {
    finish()
    await queue.stop()
  }
})
