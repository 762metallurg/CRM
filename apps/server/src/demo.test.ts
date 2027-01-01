import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from './app.ts'
import { purgeExpiredDemos } from './modules/identity/index.ts'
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

/** Each from an address of its own, so that tests do not use up each other's allowance. */
const start = (remoteAddress: string, headers: Record<string, string> = { origin: config.appUrl }, locale = 'uk') =>
  app.inject({ method: 'POST', url: '/api/demo', headers, payload: { locale }, remoteAddress })

async function visit(remoteAddress: string, locale = 'uk') {
  const response = await start(remoteAddress, undefined, locale)
  expect(response.statusCode, response.body).toBe(200)
  const cookie = response.cookies.map((c) => `${c.name}=${c.value}`).join('; ')
  const get = async (path: string, input = {}) => {
    const url = `/trpc/${path}?input=${encodeURIComponent(JSON.stringify(input))}`
    return (await app.inject({ url, headers: { cookie } })).json().result?.data
  }
  const post = (path: string, payload: object) =>
    app.inject({ method: 'POST', url: `/trpc/${path}`, headers: { cookie, origin: config.appUrl }, payload })
  return { cookie, get, post }
}

// Each visit fills a whole workspace.
describe('the public demo', { timeout: 60_000 }, () => {
  it('gives each visitor a filled workspace of their own', async () => {
    const first = await visit('10.0.0.1')
    const second = await visit('10.0.0.2', 'en')

    const me = await first.get('identity.me')
    expect(me).toMatchObject({ role: 'owner', demo: true })
    expect((await second.get('identity.me')).workspace.id).not.toBe(me.workspace.id)

    expect(await first.get('contacts.count')).toBeGreaterThanOrEqual(60)
    expect((await first.get('conversations.list')).items).toHaveLength(3)
    expect(await first.get('automation.list')).toHaveLength(1)
    const [pipeline] = await second.get('pipelines.list')
    expect(pipeline.name).toBe('Sales pipeline')
    // The past is there for the reports: closed deals with a cycle, and some gone quiet.
    const report = await second.get('reports.get', {
      pipelineId: pipeline.id,
      month: new Date().toISOString().slice(0, 7),
    })
    expect(report.stale.total).toBeGreaterThan(0)
    expect(report.now.value).toBeGreaterThan(0)
    expect(report.now.winRate).not.toBeNull()
    expect(report.before.winRate).not.toBeNull()
  })

  it('cannot connect anything real, invite anyone or import a file', async () => {
    const { post } = await visit('10.0.0.3')
    for (const [path, input] of [
      ['integrations.connectTelegram', { token: '123456:abcdefghijklmnopqrstuvwxyzABCDEFGHI' }],
      ['team.invite', { email: 'friend@example.com' }],
      ['contacts.import', { rows: [{ name: 'Хтось' }] }],
    ] as const) {
      const response = await post(path, input)
      expect(response.statusCode, `${path} ${response.body}`).toBe(403)
    }
  })

  it('is refused to another site and to an address that asks too often', async () => {
    expect((await start('10.0.0.4', { origin: 'https://evil.example' })).statusCode).toBe(403)
    for (let i = 0; i < 5; i++) await visit('10.0.0.5')
    expect((await start('10.0.0.5')).statusCode).toBe(429)
  })

  it('is deleted once its time is up, and nothing else is', async () => {
    const real = await testWorkspace(db)
    const { get } = await visit('10.0.0.6')
    const { workspace } = await get('identity.me')
    await purgeExpiredDemos(db)
    expect(await get('identity.me')).toBeDefined()

    await db.$client.query("update workspace set demo_expires_at = now() - interval '1 minute' where id = $1", [
      workspace.id,
    ])
    expect(await purgeExpiredDemos(db)).toBeGreaterThanOrEqual(1)
    expect(await get('identity.me')).toBeUndefined()
    await expect(real.api.identity.me()).resolves.toMatchObject({ demo: false })
    const left = await db.$client.query('select 1 from contact where workspace_id = $1', [workspace.id])
    expect(left.rowCount).toBe(0)
  })
})
