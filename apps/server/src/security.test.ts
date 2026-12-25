import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from './app.ts'
import { loadConfig } from './platform/config.ts'
import { createDb } from './platform/db.ts'
import { testDatabaseUrl } from './test/database.ts'
import { testWorkspace } from './test/workspace.ts'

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

const foreign = 'https://evil.example'

const signUp = (email: string, headers: Record<string, string>) =>
  app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    headers,
    payload: { name: 'Олена', email, password: 'correct-horse' },
  })

async function session(email: string) {
  const response = await signUp(email, { origin: config.appUrl })
  expect(response.statusCode, response.body).toBe(200)
  return response.cookies.map((c) => `${c.name}=${c.value}`).join('; ')
}

describe('response headers', () => {
  it.each(['/health', '/trpc/identity.me', '/api/auth/get-session', '/api/missing'])('are set on %s', async (url) => {
    const { headers } = await app.inject({ url })
    const csp = headers['content-security-policy']
    expect(csp).toContain("default-src 'self'")
    expect(csp).toContain("script-src 'self';")
    expect(csp).toContain("frame-ancestors 'none'")
    expect(headers['x-content-type-options']).toBe('nosniff')
    expect(headers['x-frame-options']).toBe('DENY')
    expect(headers['referrer-policy']).toBe('same-origin')
    expect(headers['permissions-policy']).toContain('camera=()')
    // Plain HTTP here.
    expect(headers['strict-transport-security']).toBeUndefined()
  })

  it('include Strict-Transport-Security in production', async () => {
    const production = await buildApp(db, { ...config, production: true }, { logStream: { write: () => {} } })
    const { headers } = await production.inject({ url: '/health' })
    expect(headers['strict-transport-security']).toBe('max-age=31536000')
    await production.close()
  })
})

describe('other origins', () => {
  it.each([
    ['a foreign origin', { origin: foreign }],
    ['an opaque origin', { origin: 'null' }],
    ['no origin', {}],
  ])('cannot change data with %s', async (_label, headers: Record<string, string>) => {
    const cookie = await session(`origin-${crypto.randomUUID()}@example.com`)
    const create = (extra: Record<string, string>, url = '/trpc/contacts.create') =>
      app.inject({ method: 'POST', url, headers: { cookie, ...extra }, payload: { name: 'Чужий' } })

    expect((await create(headers)).statusCode).toBe(403)
    // The same route spelled differently must not slip past the check.
    expect((await create(headers, '/%74rpc/contacts.create')).statusCode).not.toBe(200)
    expect((await create({ origin: config.appUrl })).statusCode).toBe(200)

    const count = await app.inject({ url: '/trpc/contacts.count?input=%7B%7D', headers: { cookie } })
    expect(count.json().result.data).toBe(1)
  })

  it('cannot sign up or act on a session', async () => {
    const cookie = await session('auth-origin@example.com')
    expect((await signUp('foreign@example.com', { origin: foreign })).statusCode).toBe(403)
    const rename = await app.inject({
      method: 'POST',
      url: '/api/auth/update-user',
      headers: { origin: foreign, cookie },
      payload: { name: 'Чужий' },
    })
    expect(rename.statusCode).toBe(403)
  })

  it('are never granted CORS access', async () => {
    for (const method of ['GET', 'OPTIONS'] as const) {
      for (const url of ['/trpc/identity.me', '/api/auth/get-session']) {
        const headers = { origin: foreign, 'access-control-request-method': 'POST' }
        const response = await app.inject({ method, url, headers })
        expect(response.headers['access-control-allow-origin'], `${method} ${url}`).toBeUndefined()
      }
    }
  })
})

describe('markup and SQL in stored text', () => {
  const payloads = [
    '<script>alert(1)</script>',
    '"><img src=x onerror=alert(1)>',
    "'; drop table contact; --",
    "%' or '1'='1",
    "a\\'; select pg_sleep(5) --",
  ]

  it.each(payloads)('keeps %s as plain text', async (payload) => {
    const { api } = await testWorkspace(db)
    await api.contacts.create({ name: 'Сторонній' })
    const { id } = await api.contacts.create({ name: payload, companyName: payload })
    await api.contacts.addNote({ record: { contactId: id }, body: payload })
    await api.contacts.import({ rows: [{ name: payload, company: payload, note: payload }] })

    expect((await api.contacts.get({ id })).name).toBe(payload)
    const timeline = await api.timeline.list({ record: { contactId: id } })
    expect(JSON.stringify(timeline.items)).toContain(JSON.stringify(payload).slice(1, -1))

    // Searching for it finds the two that carry it and nothing else.
    const listed = await api.contacts.list({ q: payload })
    expect(listed.items.map((c) => c.name)).toEqual([payload, payload])
    const found = await api.search.global({ q: payload })
    expect(JSON.stringify(found)).not.toContain('Сторонній')
    expect((await api.companies.list({ q: payload })).items.map((c) => c.name)).toEqual([payload])
    expect(await api.contacts.count({})).toBe(3)
  })

  it('refuses a sort or a cursor made of SQL', async () => {
    const { api } = await testWorkspace(db)
    const injected = 'name; drop table contact; --'
    await expect(api.contacts.list({ sort: injected as 'name' })).rejects.toMatchObject({ code: 'BAD_REQUEST' })
    const cursor = Buffer.from(JSON.stringify([injected, injected])).toString('base64url')
    await expect(api.contacts.list({ cursor })).rejects.toThrow()
    expect(await api.contacts.count({})).toBe(0)
  })
})
