import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { brotliDecompressSync } from 'node:zlib'
import { hashPassword as scryptHash } from 'better-auth/crypto'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { buildApp } from './app.ts'
import { loadConfig } from './platform/config.ts'
import { createDb } from './platform/db.ts'
import { testDatabaseUrl } from './test/database.ts'

const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: testDatabaseUrl() })
const db = createDb(config.databaseUrl)
let app: Awaited<ReturnType<typeof buildApp>>

beforeAll(async () => {
  app = await buildApp(db, config)
})

afterAll(async () => {
  await app.close()
  await db.$client.end()
})

async function signUp(email: string) {
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    headers: { origin: config.appUrl },
    payload: { name: 'Олена', email, password: 'correct-horse' },
  })
  expect(response.statusCode, response.body).toBe(200)
  return response.cookies.map((c) => `${c.name}=${c.value}`).join('; ')
}

const me = (cookie?: string) =>
  app.inject({ method: 'GET', url: '/trpc/identity.me', headers: cookie ? { cookie } : {} })

describe('identity', () => {
  it('rejects a visitor who is not signed in', async () => {
    expect((await me()).statusCode).toBe(401)
  })

  const signIn = (email: string, password: string) =>
    app.inject({
      method: 'POST',
      url: '/api/auth/sign-in/email',
      headers: { origin: config.appUrl },
      payload: { email, password },
    })

  const storedHash = async (email: string): Promise<string> => {
    const { rows } = await db.$client.query(
      'select a.password from account a join "user" u on u.id = a.user_id where u.email = $1',
      [email],
    )
    return rows[0].password
  }

  it('stores a new password as Argon2id', async () => {
    await signUp('argon@example.com')
    expect(await storedHash('argon@example.com')).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/)
    expect((await signIn('argon@example.com', 'correct-horse')).statusCode).toBe(200)
    expect((await signIn('argon@example.com', 'wrong-horse')).statusCode).toBe(401)
  })

  it('moves an account from scrypt to Argon2id when it next signs in', async () => {
    const email = 'legacy@example.com'
    await signUp(email)
    const legacy = await scryptHash('correct-horse')
    await db.$client.query(
      'update account set password = $1 where user_id = (select id from "user" where email = $2)',
      [legacy, email],
    )

    expect((await signIn(email, 'wrong-horse')).statusCode).toBe(401)
    expect(await storedHash(email)).toBe(legacy)

    expect((await signIn(email, 'correct-horse')).statusCode).toBe(200)
    expect(await storedHash(email)).toMatch(/^\$argon2id\$/)
    expect((await signIn(email, 'correct-horse')).statusCode).toBe(200)
  })

  it('records the real client address, not one the client claims', async () => {
    await app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      headers: { origin: config.appUrl, 'x-client-ip': '203.0.113.9' },
      payload: { name: 'Spoof', email: 'spoof@example.com', password: 'correct-horse' },
    })
    const { rows } = await db.$client.query(
      `select s.ip_address from session s join "user" u on u.id = s.user_id where u.email = 'spoof@example.com'`,
    )
    expect(rows[0].ip_address).toBe('127.0.0.1')
  })

  it('takes the client address from the platform header only when one is configured', async () => {
    const behindPlatform = await buildApp(db, { ...config, clientIpHeader: 'cf-connecting-ip' })
    const addressRecorded = async (target: typeof app, email: string) => {
      await target.inject({
        method: 'POST',
        url: '/api/auth/sign-up/email',
        headers: { origin: config.appUrl, 'cf-connecting-ip': '203.0.113.7' },
        payload: { name: 'Proxy', email, password: 'correct-horse' },
      })
      const { rows } = await db.$client.query(
        'select s.ip_address from session s join "user" u on u.id = s.user_id where u.email = $1',
        [email],
      )
      return rows[0].ip_address
    }

    expect(await addressRecorded(behindPlatform, 'platform@example.com')).toBe('203.0.113.7')
    expect(await addressRecorded(app, 'direct@example.com')).toBe('127.0.0.1')
    await behindPlatform.close()
  })

  it('gives each new user their own workspace and owner role', async () => {
    const first = (await me(await signUp('first@example.com'))).json().result.data
    const second = (await me(await signUp('second@example.com'))).json().result.data

    expect(first.role).toBe('owner')
    expect(first.user.email).toBe('first@example.com')
    expect(second.workspace.id).not.toBe(first.workspace.id)
  })

  it('creates exactly one workspace under concurrent first requests', async () => {
    const cookie = await signUp('race@example.com')
    const responses = await Promise.all(Array.from({ length: 8 }, () => me(cookie)))
    const ids = new Set(responses.map((r) => r.json().result.data.workspace.id))

    expect(ids.size).toBe(1)
    const orphans = await db.$client.query(
      'select count(*)::int as n from workspace w where not exists (select 1 from membership m where m.workspace_id = w.id)',
    )
    expect(orphans.rows[0].n).toBe(0)
  })

  it('sends a renewed cookie when it extends a session', async () => {
    const cookie = await signUp('renew@example.com')
    expect((await me(cookie)).headers['set-cookie']).toBeUndefined()

    // Two of the seven days used: past the one-day refresh age.
    await db.$client.query(
      `update session set expires_at = now() + interval '5 days'
       where user_id = (select id from "user" where email = 'renew@example.com')`,
    )
    // Compression rewraps the tRPC response, so ask for it the way a browser does.
    const response = await app.inject({ url: '/trpc/identity.me', headers: { cookie, 'accept-encoding': 'br' } })
    const renewed = response.cookies.find((c) => c.name.endsWith('session_token'))

    expect(response.statusCode).toBe(200)
    expect(renewed?.maxAge).toBe(7 * 24 * 60 * 60)
  })

  it.each([
    ['empty', '   '],
    ['too long', 'a'.repeat(101)],
  ])('refuses an %s name on sign-up and on update', async (_label, name) => {
    const signUpResponse = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      headers: { origin: config.appUrl },
      payload: { name, email: 'badname@example.com', password: 'correct-horse' },
    })
    expect(signUpResponse.statusCode).toBe(400)
    const stored = await db.$client.query(`select 1 from "user" where email = 'badname@example.com'`)
    expect(stored.rowCount).toBe(0)

    const cookie = await signUp(`rename-${name.length}@example.com`)
    const update = await app.inject({
      method: 'POST',
      url: '/api/auth/update-user',
      headers: { origin: config.appUrl, cookie },
      payload: { name },
    })
    expect(update.statusCode).toBe(400)
    expect((await me(cookie)).json().result.data.user.name).toBe('Олена')
  })

  it('refuses an oversized auth request', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/auth/sign-up/email',
      headers: { origin: config.appUrl },
      payload: { name: 'a'.repeat(1024 * 1024), email: 'huge@example.com', password: 'correct-horse' },
    })
    expect(response.statusCode).toBe(413)
  })
})

describe('batched calls', () => {
  it('takes as many procedures in one path as a screen asks for at once', async () => {
    const cookie = await signUp('batch@example.com')
    const names = Array.from({ length: 20 }, () => 'identity.me').join(',')
    const response = await app.inject({ url: `/trpc/${names}?batch=1`, headers: { cookie } })
    expect(response.statusCode).toBe(200)
  })
})

describe('logging', () => {
  it('reports a failed request outside production, and nothing else', async () => {
    const lines: string[] = []
    const quiet = vi.spyOn(console, 'error').mockImplementation(() => {})
    const broken = createDb(testDatabaseUrl('nytka_missing'))
    const failing = await buildApp(broken, config, { logStream: { write: (line) => lines.push(line) } })
    const cookie = await signUp('logs@example.com')

    await failing.inject({ url: '/health' })
    const response = await failing.inject({ url: '/trpc/identity.me', headers: { cookie } })

    expect(response.statusCode).toBe(500)
    expect(lines).toHaveLength(1)
    expect(lines[0]).toContain('"level":50')
    await failing.close()
    await broken.$client.end()
    quiet.mockRestore()
  })
})

describe('the request log', () => {
  it('leaves out query strings, which hold what people search for', async () => {
    const lines: string[] = []
    const logged = await buildApp(
      db,
      { ...config, production: true },
      { logStream: { write: (line) => lines.push(line) } },
    )
    const cookie = await signUp('search-log@example.com')
    const input = encodeURIComponent(JSON.stringify({ q: 'Mariia' }))
    const response = await logged.inject({ url: `/trpc/search.global?input=${input}`, headers: { cookie } })
    await logged.close()

    expect(response.statusCode).toBe(200)
    expect(lines.join('')).toContain('"url":"/trpc/search.global"')
    expect(lines.join('')).not.toContain('Mariia')
  })
})

describe('database pool', () => {
  it('survives the server closing its connections', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const other = createDb(config.databaseUrl)
    const idle = await other.$client.connect()
    const busy = await other.$client.connect()
    const pids = [idle, busy].map((client) => (client as unknown as { processID: number }).processID)
    idle.release()

    await db.$client.query('select pg_terminate_backend(pid) from unnest($1::int[]) as pid', [pids])
    await vi.waitFor(() => expect(log).toHaveBeenCalled())
    await expect(busy.query('select 1')).rejects.toThrow()
    busy.release(true)

    expect((await other.$client.query('select 1 as ok')).rows[0].ok).toBe(1)
    await other.$client.end()
    log.mockRestore()
  })
})

describe('built web app', () => {
  const webRoot = mkdtempSync(join(tmpdir(), 'nytka-web-'))
  const script = `console.log(${JSON.stringify('x'.repeat(4000))})`
  let site: Awaited<ReturnType<typeof buildApp>>

  beforeAll(async () => {
    mkdirSync(join(webRoot, 'assets'))
    writeFileSync(join(webRoot, 'index.html'), '<!doctype html><title>Nytka</title>')
    writeFileSync(join(webRoot, 'assets', 'index-abc123.js'), script)
    site = await buildApp(db, config, { webRoot })
  })

  afterAll(async () => {
    await site.close()
    rmSync(webRoot, { recursive: true, force: true })
  })

  it('caches hashed assets for good and compresses them', async () => {
    const response = await site.inject({ url: '/assets/index-abc123.js', headers: { 'accept-encoding': 'br' } })

    expect(response.headers['cache-control']).toBe('public, max-age=31536000, immutable')
    expect(response.headers['content-encoding']).toBe('br')
    expect(brotliDecompressSync(response.rawPayload).toString()).toBe(script)
  })

  it('makes the browser revalidate the page, on any route', async () => {
    for (const url of ['/', '/index.html', '/deals']) {
      const response = await site.inject({ url })
      expect(response.body, url).toContain('<title>Nytka</title>')
      expect(response.headers['cache-control'], url).toBe('no-cache')
    }
  })

  it('returns 404 for a missing asset', async () => {
    expect((await site.inject({ url: '/assets/index-old.js' })).statusCode).toBe(404)
  })
})

describe('errors', () => {
  it('keeps query text and values of an unexpected failure to the server log', async () => {
    const cookie = await signUp('errors@example.com')
    let log = ''
    const logged = await buildApp(db, config, {
      logStream: {
        write(line) {
          log += line
        },
      },
    })
    const list = () => logged.inject({ method: 'GET', url: '/trpc/companies.list?input=%7B%7D', headers: { cookie } })
    expect((await list()).statusCode).toBe(200)

    await db.$client.query('alter table company rename to company_hidden')
    try {
      const response = await list()
      expect(response.statusCode).toBe(500)
      expect(response.json().error.message).toBe('INTERNAL_SERVER_ERROR')
      expect(response.body).not.toMatch(/select|relation|stack/)
      expect(log).toContain('Failed query')
    } finally {
      await db.$client.query('alter table company_hidden rename to company')
      await logged.close()
    }
  })
})
