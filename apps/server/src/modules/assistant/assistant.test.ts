import type { AssistantEvent } from '@nytka/shared'
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildApp } from '../../app.ts'
import { loadConfig } from '../../platform/config.ts'
import { createDb } from '../../platform/db.ts'
import { createCallerFactory } from '../../platform/trpc.ts'
import { appRouter } from '../../router.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { createFakeLlm } from '../../test/fake-llm.ts'
import { createGoogle } from '../google/index.ts'
import { ensureMembership, membership } from '../identity/index.ts'
import { createMessaging } from '../messaging/index.ts'

const llm = createFakeLlm()
const url = testDatabaseUrl()
const db = createDb(url)
const plain = loadConfig({ NODE_ENV: 'test', DATABASE_URL: url })
const messaging = createMessaging(plain)
const logged: string[] = []
let app: Awaited<ReturnType<typeof buildApp>>
let off: typeof app
let config: typeof plain
let address: string

beforeAll(async () => {
  const LLM_BASE_URL = await llm.start()
  config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: url, LLM_BASE_URL, LLM_API_KEY: 'k', LLM_MODEL: 'fake' })
  app = await buildApp(db, config, { messaging, logStream: { write: (line) => logged.push(line) } })
  off = await buildApp(db, plain, { messaging })
  address = await app.listen({ port: 0, host: '127.0.0.1' })
})
beforeEach(() => llm.reset())
afterAll(async () => {
  await app.close()
  await off.close()
  await llm.stop()
  await db.$client.end()
})

/** A signed-up person: their cookie, and the app's procedures called as them. */
async function person(name = 'Олексій') {
  const response = await app.inject({
    method: 'POST',
    url: '/api/auth/sign-up/email',
    headers: { origin: config.appUrl },
    payload: { name, email: `${crypto.randomUUID()}@example.com`, password: 'correct-horse' },
  })
  const cookie = response.cookies.map((c) => `${c.name}=${c.value}`).join('; ')
  const user = response.json().user as { id: string; name: string; email: string }
  const own = async () => ensureMembership(db, user)
  const caller = async () =>
    createCallerFactory(appRouter)({
      db,
      messaging,
      google: createGoogle(db, config, messaging),
      user,
      membership: await own(),
    })
  await own()
  return { cookie, user, own, caller }
}
type Person = Awaited<ReturnType<typeof person>>

const post = (who: Person | null, payload: object, origin = config.appUrl, target = app) =>
  target.inject({
    method: 'POST',
    url: '/api/assistant/chat',
    headers: { origin, ...(who && { cookie: who.cookie }) },
    payload,
  })

const events = (body: string) =>
  body
    .split('\n\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line.replace(/^data: /, '')) as AssistantEvent)

async function ask(who: Person, text: string, extra: object = {}) {
  const response = await post(who, { text, ...extra })
  expect(response.statusCode, response.body).toBe(200)
  const all = events(response.body)
  const first = all[0]
  if (first?.type !== 'chat') throw new Error('no chat event')
  return {
    chatId: first.chatId,
    all,
    text: all.map((event) => (event.type === 'text' ? event.delta : '')).join(''),
  }
}

/** What the model was given as the result of its latest tool call. */
const toolResult = () => {
  const message = llm.requests.at(-1)?.messages.findLast((m) => m.role === 'tool')
  return String(message?.content)
}

describe('who may ask', () => {
  it('is off without a model', async () => {
    const who = await person()
    expect((await post(who, { text: 'Привіт' }, plain.appUrl, off)).statusCode).toBe(404)
    const status = await off.inject({ url: '/api/assistant', headers: { cookie: who.cookie } })
    expect(status.json()).toEqual({ enabled: false })
  })

  it('takes a signed-in person on the app’s own page, and nobody else', async () => {
    const who = await person()
    expect((await post(null, { text: 'Привіт' })).statusCode).toBe(401)
    expect((await post(who, { text: 'Привіт' }, 'https://evil.example')).statusCode).toBe(403)
    expect((await post(who, { text: '  ' })).statusCode).toBe(400)
    expect((await post(who, { text: 'Привіт', timeZone: 'Mars/Olympus' })).statusCode).toBe(400)
    expect(llm.requests).toEqual([])
  })

  it('takes ten questions a minute', async () => {
    const who = await person()
    for (let i = 0; i < 10; i++) await ask(who, 'Привіт')
    expect((await post(who, { text: 'Ще' })).statusCode).toBe(429)
  })
})

describe('a reply', () => {
  it('runs the tools the model calls and streams the answer', async () => {
    const who = await person()
    const api = await who.caller()
    await api.pipelines.ensure({ name: 'Продажі', stages: [{ name: 'Новий', probability: 10 }] })
    const [pipeline] = await api.pipelines.list()
    const stageId = pipeline?.stages[0]?.id ?? ''
    await api.deals.create({ title: 'Сайт для Ромашки', stageId, amount: 8_500_000 })
    llm.say({ tool: 'list_deals', args: { sort: 'idle' } }, { text: 'Одна угода: 85 000 грн.' })

    const reply = await ask(who, 'Які угоди без руху?', { open: { dealId: crypto.randomUUID() } })

    expect(reply.all.map((event) => event.type)).toEqual(['chat', 'step', 'text', 'done'])
    expect(reply.all[1]).toEqual({ type: 'step', tool: 'list_deals' })
    expect(reply.text).toBe('Одна угода: 85 000 грн.')
    // Money in whole units, and no empty fields.
    expect(toolResult()).toContain('"amount":85000,')
    expect(toolResult()).not.toContain('null')
    const [system] = llm.requests[0]?.messages ?? []
    expect(system?.content).toContain('Europe/Kyiv')
    expect(system?.content).toContain('Open on screen: the deal with id')
    expect(llm.requests[0]?.tools?.map((t) => t.function.name)).toContain('get_report')
  })

  it('says which records an answer names', async () => {
    const who = await person()
    const api = await who.caller()
    const { id } = await api.contacts.create({ name: 'Ірина Коваль', channels: [] })
    llm.say({ tool: 'search', args: { query: 'Ірина' } }, { text: 'Напишіть Ірині Коваль.' })

    const { chatId } = await ask(who, 'Кому написати?')

    const [, answer] = await api.assistant.messages({ chatId })
    expect(answer?.records).toEqual([{ record: { contactId: id }, name: 'Ірина Коваль' }])
  })

  it('keeps the chat and gives it to the model again', async () => {
    const who = await person()
    llm.say({ tool: 'list_members', args: {} }, { text: 'Лише ви.' })
    const first = await ask(who, 'Хто в команді?')
    llm.say({ text: 'Так.' })
    const second = await ask(who, 'Точно?', { chatId: first.chatId })

    expect(second.chatId).toBe(first.chatId)
    expect(llm.requests.at(-1)?.messages.map((m) => m.role)).toEqual([
      'system',
      'user',
      'assistant',
      'tool',
      'assistant',
      'user',
    ])
    const api = await who.caller()
    expect((await api.assistant.chats({})).items).toMatchObject([{ id: first.chatId, title: 'Хто в команді?' }])
    expect(await api.assistant.messages({ chatId: first.chatId })).toMatchObject([
      { role: 'user', text: 'Хто в команді?', steps: [] },
      { role: 'assistant', text: 'Лише ви.', steps: ['list_members'] },
      { role: 'user', text: 'Точно?' },
      { role: 'assistant', text: 'Так.' },
    ])
  })

  it('makes the model answer after eight steps', async () => {
    const who = await person()
    llm.say(...Array(7).fill({ tool: 'list_members', args: {} }), { text: 'Досить.' })
    const reply = await ask(who, 'Кружляй')
    expect(llm.requests).toHaveLength(8)
    expect(llm.requests.map((r) => r.tool_choice)).toEqual([...Array(7).fill('auto'), 'none'])
    expect(reply.all.at(-1)).toEqual({ type: 'done' })
  })

  it('says only that it failed, and logs nothing of the question', async () => {
    const who = await person()
    logged.length = 0
    llm.say({ fail: 400 })
    const reply = await ask(who, 'Таємне запитання')
    expect(reply.all.map((event) => event.type)).toEqual(['chat', 'error'])
    expect(reply.all.at(-1)).toEqual({ type: 'error', code: 'UNAVAILABLE' })
    expect(logged.join('')).toContain('assistant failed')
    expect(logged.join('')).not.toContain('Таємне')
    // The next question is answered: the one that failed left nothing broken behind.
    expect((await ask(who, 'Ще раз', { chatId: reply.chatId })).text).toBe('Гаразд.')
  })

  it('stops when the asker leaves, keeping what was written, one reply at a time', async () => {
    const who = await person()
    llm.say({ hang: 'Почина' })
    const leave = new AbortController()
    const response = await fetch(`${address}/api/assistant/chat`, {
      method: 'POST',
      headers: { origin: config.appUrl, cookie: who.cookie, 'content-type': 'application/json' },
      body: JSON.stringify({ text: 'Розкажи довго' }),
      signal: leave.signal,
    })
    const reader = response.body?.getReader()
    let seen = ''
    while (!seen.includes('Почина')) seen += new TextDecoder().decode((await reader?.read())?.value)
    expect((await post(who, { text: 'І ще' })).statusCode).toBe(409)
    leave.abort()

    const api = await who.caller()
    const [chat] = (await api.assistant.chats({})).items
    await vi.waitFor(async () => {
      const messages = await api.assistant.messages({ chatId: chat?.id ?? '' })
      expect(messages.map((m) => m.text)).toEqual(['Розкажи довго', 'Почина'])
    })
    await vi.waitFor(async () => expect((await post(who, { text: 'І ще' })).statusCode).toBe(200))
  })
})

describe('what it may see', () => {
  it('keeps each chat to its writer, and each workspace to itself', async () => {
    const owner = await person()
    const stranger = await person('Чужий')
    const { id: contactId } = await (await owner.caller()).contacts.create({ name: 'Олена' })
    const first = await ask(owner, 'Привіт')

    expect((await post(stranger, { text: 'Що там?', chatId: first.chatId })).statusCode).toBe(404)
    const api = await stranger.caller()
    await expect(api.assistant.messages({ chatId: first.chatId })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    llm.say({ tool: 'get_contact', args: { id: contactId } }, { text: 'Не знайшов.' })
    await ask(stranger, 'Покажи контакт')
    expect(toolResult()).toBe('{"error":"NOT_FOUND"}')
  })

  it('shows a member only the mail their screens show, and drops their chats when they leave', async () => {
    const owner = await person()
    const member = await person('Софія')
    const { workspaceId } = await owner.own()
    await db.delete(membership).where(eq(membership.userId, member.user.id))
    await db.insert(membership).values({ workspaceId, userId: member.user.id, role: 'member' })
    const ownerApi = await owner.caller()
    const memberApi = await member.caller()
    await ownerApi.integrations.enableSimulator()
    // The member put the address in, so its mail is not theirs to read until the owner shares it.
    const { id: contactId } = await memberApi.contacts.create({
      name: 'Лікар',
      channels: [{ kind: 'email', value: 'doctor@example.com' }],
    })
    await ownerApi.email.simulate({ contactId, subject: 'Аналізи', text: 'Результати готові' })
    // Made-up mail is everybody's, so the account stands for a connected Google one.
    await db.execute(sql`update integration_account set provider = 'google' where workspace_id = ${workspaceId}`)

    llm.say({ tool: 'list_conversations', args: { filter: 'email' } }, { text: 'Пусто.' })
    await ask(member, 'Які листи?')
    expect(toolResult()).not.toContain('Аналізи')
    llm.say({ tool: 'list_conversations', args: { filter: 'email' } }, { text: 'Один.' })
    await ask(owner, 'Які листи?')
    expect(toolResult()).toContain('Аналізи')

    await ownerApi.team.remove({ userId: member.user.id })
    const left = await db.execute(
      sql`select count(*)::int as count from assistant_chat where workspace_id = ${workspaceId}`,
    )
    expect((left as unknown as { rows: { count: number }[] }).rows[0]?.count).toBe(1)
  })
})
