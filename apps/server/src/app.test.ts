import { afterAll, beforeAll, describe, expect, it } from 'vitest'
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
})
