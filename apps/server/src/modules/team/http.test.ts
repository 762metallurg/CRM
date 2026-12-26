import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../../app.ts'
import { loadConfig } from '../../platform/config.ts'
import { createDb } from '../../platform/db.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { createMessaging } from '../messaging/index.ts'

const config = loadConfig({
  NODE_ENV: 'test',
  DATABASE_URL: testDatabaseUrl(),
  GOOGLE_CLIENT_ID: 'id',
  GOOGLE_CLIENT_SECRET: 'secret',
  GOOGLE_ALLOWED_EMAILS: 'owner@gmail.example',
})
const db = createDb(config.databaseUrl)
const messaging = createMessaging(config)
const log: string[] = []
let app: Awaited<ReturnType<typeof buildApp>>
let address: string

beforeAll(async () => {
  // As production logs, every request included, to see that no token gets there.
  const logged = { ...config, production: true }
  app = await buildApp(db, logged, { messaging, logStream: { write: (line) => void log.push(line) } })
  address = await app.listen({ port: 0, host: '127.0.0.1' })
})
afterAll(async () => {
  await app.close()
  await db.$client.end()
})

/** A new account, signed up over HTTP as the sign-up screen does it. */
async function person(name: string) {
  const email = `${randomUUID()}@example.com`
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    headers: { origin: config.appUrl },
    payload: { name, email: email.toUpperCase(), password: 'correct-horse' },
  })
  expect(response.statusCode, response.body).toBe(200)
  const cookie = response.cookies.map((c) => `${c.name}=${c.value}`).join('; ')
  const post = (path: string, payload: unknown, headers: Record<string, string> = {}) =>
    app.inject({
      method: 'POST',
      url: `/trpc/${path}`,
      headers: { origin: config.appUrl, cookie, ...headers },
      payload: payload as object,
    })
  const get = async (path: string) => app.inject({ method: 'GET', url: `/trpc/${path}`, headers: { cookie } })
  return { email, cookie, post, get }
}

describe('joining and leaving over HTTP', () => {
  it('invites, joins, closes the live stream and the session on removal, and logs no token', async () => {
    const owner = await person('Олексій')
    const taras = await person('Тарас')
    const invited = await owner.post('team.invite', { email: taras.email })
    const { token } = invited.json().result.data as { token: string }

    // Another site cannot make their browser accept it.
    expect((await taras.post('team.accept', { token }, { origin: 'https://evil.example' })).statusCode).toBe(403)
    expect((await taras.post('team.inviteInfo', { token })).json().result.data.status).toBe('ok')
    expect((await taras.post('team.accept', { token })).statusCode).toBe(200)
    expect((await taras.get('identity.me')).json().result.data.role).toBe('member')
    expect((await taras.get('team.overview')).statusCode).toBe(403)

    const google = await app.inject({ url: '/oauth/google/start', headers: { cookie: taras.cookie } })
    expect(google.headers.location).toBe('/settings?section=integrations&google=forbidden')

    const stream = await fetch(`${address}/events`, { headers: { cookie: taras.cookie } })
    expect(stream.status).toBe(200)
    const reader = (stream.body as ReadableStream<Uint8Array>).getReader()
    await reader.read()
    const members = (await owner.get('team.overview')).json().result.data.members as { id: string; email: string }[]
    const userId = members.find((one) => one.email === taras.email)?.id
    expect((await owner.post('team.remove', { userId })).statusCode).toBe(200)

    // The stream ends without waiting for its half hour.
    while (!(await reader.read()).done);
    expect((await taras.get('identity.me')).statusCode).toBe(401)
    expect((await fetch(`${address}/events`, { headers: { cookie: taras.cookie } })).status).toBe(401)

    expect(log.join('')).toContain('/trpc/team.accept')
    expect(log.join('')).not.toContain(token)
  })
})
