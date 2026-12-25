import { randomInt, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'
import type { AddressInfo } from 'node:net'
import { sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildApp } from '../../app.ts'
import { loadConfig } from '../../platform/config.ts'
import { createDb } from '../../platform/db.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { testWorkspace } from '../../test/workspace.ts'
import { deliver } from './delivery.ts'
import { createMessaging } from './runtime.ts'

const db = createDb(testDatabaseUrl())

/** A stand-in for the Bot API. The token's number is the bot's id; a chat of 403 has blocked the bot. */
const calls: { token: string; method: string; body: Record<string, unknown> }[] = []
const telegram = createServer((request, response) => {
  let text = ''
  request.on('data', (chunk) => {
    text += chunk
  })
  request.on('end', () => {
    const [, token = '', method = ''] = /^\/bot([^/]+)\/(\w+)$/.exec(request.url ?? '') ?? []
    const body = JSON.parse(text || '{}') as Record<string, unknown>
    calls.push({ token, method, body })
    const bad = token.startsWith('99999:')
    // A token ending in "b" cannot set a webhook.
    const blocked = body.chat_id === 403 || (method === 'setWebhook' && token.endsWith('b'))
    response.statusCode = bad ? 401 : blocked ? 403 : 200
    const results: Record<string, unknown> = {
      getMe: { id: Number(token.split(':')[0]), username: `bot${token.split(':')[0]}` },
      sendMessage: { message_id: calls.length },
    }
    response.end(JSON.stringify(bad || blocked ? { ok: false } : { ok: true, result: results[method] ?? true }))
  })
})

let apiUrl: string
beforeAll(async () => {
  await new Promise<void>((resolve) => telegram.listen(0, '127.0.0.1', resolve))
  apiUrl = `http://127.0.0.1:${(telegram.address() as AddressInfo).port}`
})
afterAll(async () => {
  telegram.close()
  await db.$client.end()
})

const newToken = () => `${randomInt(100_000, 999_999_999)}:${'a'.repeat(35)}`

async function setUp() {
  const config = loadConfig({ APP_URL: 'https://crm.example', TELEGRAM_API_URL: apiUrl })
  const queued: string[] = []
  const messaging = createMessaging(config, {
    sendMessage: async (_tx, id) => {
      queued.push(id)
    },
  })
  const workspace = await testWorkspace(db, 'Олексій', messaging)
  const app = await buildApp(db, config, { messaging })
  return { ...workspace, app, queued, config }
}

async function connected() {
  const context = await setUp()
  const token = newToken()
  const { id } = await context.api.integrations.connectTelegram({ token })
  const secret = calls.findLast((c) => c.method === 'setWebhook' && c.token === token)?.body.secret_token as string
  const post = (update: unknown, given = secret) =>
    context.app.inject({
      method: 'POST',
      url: `/webhooks/telegram/${id}`,
      headers: { 'x-telegram-bot-api-secret-token': given },
      payload: update as object,
    })
  return { ...context, accountId: id, token, secret, post }
}

let nextUpdate = 1
const update = (text: string, { chat = 700, username = 'iryna_sh', message = nextUpdate } = {}) => ({
  update_id: nextUpdate++,
  message: {
    message_id: message,
    date: 1_790_000_000,
    chat: { id: chat, type: 'private' },
    from: { is_bot: false, first_name: 'Ірина', last_name: 'Шевчук', username },
    text,
  },
})

describe('connecting a bot', () => {
  it('checks the token, sets the webhook and never stores or returns the token in the clear', async () => {
    const { api, accountId, token } = await connected()
    const webhook = calls.findLast((c) => c.method === 'setWebhook' && c.token === token)
    expect(webhook?.body.url).toBe(`https://crm.example/webhooks/telegram/${accountId}`)
    const list = await api.integrations.list()
    expect(list).toMatchObject([{ provider: 'telegram', name: `@bot${token.split(':')[0]}`, error: null }])
    expect(JSON.stringify(list)).not.toContain(token)
    const stored = await db.execute<{ row: string }>(
      sql`select row_to_json(a)::text as row from integration_account a where id = ${accountId}`,
    )
    expect(stored.rows[0]?.row).not.toContain('aaaaaaaaaa')
  })

  it('refuses a bad token and a bot another workspace has', async () => {
    const { token } = await connected()
    const other = await setUp()
    await expect(other.api.integrations.connectTelegram({ token: `99999:${'a'.repeat(35)}` })).rejects.toThrow(
      'INVALID_TOKEN',
    )
    await expect(other.api.integrations.connectTelegram({ token })).rejects.toThrow('BOT_IN_USE')
    await expect(other.api.integrations.connectTelegram({ token: 'hello' })).rejects.toThrow()
    expect(await other.api.integrations.list()).toEqual([])
  })

  it('leaves a working account alone when connecting it again fails', async () => {
    const { api, token, post } = await connected()
    const replacement = `${token.split(':')[0]}:${'b'.repeat(35)}`
    await expect(api.integrations.connectTelegram({ token: replacement })).rejects.toThrow('BLOCKED')
    expect(await api.integrations.list()).toHaveLength(1)
    expect((await post(update('Досі тут'))).statusCode).toBe(200)
  })

  it('keeps the chats after disconnecting and brings them back on reconnecting', async () => {
    const { api, accountId, token, post } = await connected()
    await post(update('Привіт'))
    await api.integrations.disconnect({ id: accountId })
    expect((await post(update('Ще'))).statusCode).toBe(401)
    const [chat] = (await api.conversations.list({})).items
    expect(chat).toMatchObject({ connected: false, preview: 'Привіт' })
    await expect(api.conversations.send({ conversationId: chat?.id as string, text: 'x' })).rejects.toThrow(
      'DISCONNECTED',
    )
    expect((await api.integrations.connectTelegram({ token })).id).toBe(accountId)
    expect((await api.conversations.list({})).items[0]).toMatchObject({ connected: true })
  })
})

describe('unanswered chats', () => {
  it('are only those that can still be answered, so they never crowd out others', async () => {
    const { api } = await setUp()
    const { id } = await api.integrations.enableSimulator()
    await api.conversations.simulate({ sender: { name: 'Тест' }, text: 'Привіт' })
    const unanswered = async () => (await api.conversations.list({ filter: 'unanswered' })).items
    expect(await unanswered()).toHaveLength(1)

    await api.integrations.disconnect({ id })
    expect(await unanswered()).toEqual([])
    expect(await api.conversations.counts()).toEqual({ unread: 1, unanswered: 0 })
    expect((await api.conversations.list({})).items).toHaveLength(1)
  })
})

describe('incoming messages', () => {
  it('are accepted only with the secret, once each, from people in private chats', async () => {
    const { api, post } = await connected()
    const first = update('Скільки коштує лендинг?')
    expect((await post(first, 'wrong')).statusCode).toBe(401)
    expect((await post(first)).statusCode).toBe(200)
    expect((await post(first)).statusCode).toBe(200)
    const group = update('у групі', { chat: -5 })
    group.message.chat.type = 'group'
    expect((await post(group)).statusCode).toBe(200)
    expect((await post({ nonsense: true })).statusCode).toBe(200)
    const { text: _, ...notice } = update('').message
    expect((await post({ update_id: 900, message: { ...notice, pinned_message: {} } })).statusCode).toBe(200)

    const [chat, ...rest] = (await api.conversations.list({})).items
    expect(rest).toEqual([])
    expect(chat).toMatchObject({ name: 'Ірина Шевчук', username: 'iryna_sh', contactId: null, unread: 1 })
    const messages = await api.conversations.messages({ conversationId: chat?.id as string })
    expect(messages.items.map((m) => [m.direction, m.body, m.status])).toEqual([
      ['in', 'Скільки коштує лендинг?', 'received'],
    ])
    expect(await api.conversations.counts()).toEqual({ unread: 1, unanswered: 1 })
  })

  it('shows an attachment by its kind and caption, and drops what the database cannot hold', async () => {
    const { api, post } = await connected()
    const photo = update('')
    const { text: _, ...message } = photo.message
    await post({ ...photo, message: { ...message, photo: [{}], caption: 'Ось\u0000 фото' } })
    const [chat] = (await api.conversations.list({})).items
    expect(chat).toMatchObject({ previewKind: 'photo', preview: 'Ось фото' })
  })

  it('go to the contact with that handle, and move with the chat when it is linked elsewhere', async () => {
    const { api, post } = await connected()
    const contact = await api.contacts.create({
      name: 'Ірина',
      companyName: 'Студія',
      channels: [{ kind: 'telegram', value: '@Iryna_SH' }],
    })
    await post(update('Привіт'))
    const [chat] = (await api.conversations.list({ contactId: contact.id })).items
    expect(chat).toMatchObject({ contactName: 'Ірина', companyName: 'Студія' })

    const timeline = async (contactId: string) =>
      (await api.timeline.list({ record: { contactId } })).items.filter((a) => a.type === 'message')
    expect((await timeline(contact.id)).map((a) => a.messageBody)).toEqual(['Привіт'])

    const other = await api.contacts.create({ name: 'Інша' })
    await api.conversations.link({ conversationId: chat?.id as string, contactId: other.id })
    expect(await timeline(contact.id)).toHaveLength(0)
    expect(await timeline(other.id)).toHaveLength(1)
    expect((await api.contacts.get({ id: other.id })).channels.map((c) => c.value)).toEqual([])

    // A deleted contact leaves the chat with an unknown sender.
    await api.contacts.delete({ ids: [other.id] })
    expect((await api.conversations.get({ id: chat?.id as string })).contactId).toBeNull()
  })

  it('can become a new contact, with the history that was already there', async () => {
    const { api, post } = await connected()
    await post(update('Добрий день', { username: 'nazar_p' }))
    const [chat] = (await api.conversations.list({})).items
    const { id } = await api.conversations.createContact({
      conversationId: chat?.id as string,
      name: 'Назар Петренко',
      companyName: 'Barber Lab',
    })
    expect((await api.contacts.get({ id })).channels).toMatchObject([{ kind: 'telegram', value: '@nazar_p' }])
    const entries = (await api.timeline.list({ record: { contactId: id } })).items
    expect(entries.some((a) => a.type === 'message' && a.messageBody === 'Добрий день')).toBe(true)
  })
})

describe('replies', () => {
  it('are queued, sent once however often the job runs, and leave the chat answered', async () => {
    const { api, messaging, queued, post, token } = await connected()
    await post(update('Привіт'))
    const [chat] = (await api.conversations.list({})).items
    const conversationId = chat?.id as string
    const { id } = await api.conversations.send({ conversationId, text: 'Добрий день!' })
    expect(queued).toEqual([id])
    const last = async () => (await api.conversations.messages({ conversationId })).items[0]
    expect(await last()).toMatchObject({ direction: 'out', status: 'pending', authorName: 'Олексій' })

    await Promise.all([deliver(db, messaging, id), deliver(db, messaging, id)])
    expect(calls.filter((c) => c.method === 'sendMessage' && c.token === token)).toHaveLength(1)
    expect(await last()).toMatchObject({ status: 'sent' })
    expect((await api.conversations.list({ filter: 'unanswered' })).items).toEqual([])
    expect(await api.conversations.counts()).toEqual({ unread: 0, unanswered: 0 })
  })

  it('say why they failed and can be sent again', async () => {
    const { api, messaging, queued, post } = await connected()
    await post(update('Привіт', { chat: 403 }))
    const conversationId = (await api.conversations.list({})).items[0]?.id as string
    const { id } = await api.conversations.send({ conversationId, text: 'Ау' })
    await deliver(db, messaging, id)
    expect((await api.conversations.messages({ conversationId })).items[0]).toMatchObject({
      status: 'failed',
      error: 'BLOCKED',
    })
    expect((await api.conversations.list({})).items[0]).toMatchObject({ lastDirection: 'out', lastFailed: true })
    await api.conversations.retry({ id })
    expect((await api.conversations.list({})).items[0]).toMatchObject({ lastFailed: false })
    expect(queued).toEqual([id, id])
    await expect(api.conversations.retry({ id })).rejects.toThrow('NOT_FOUND')
  })
})

describe('a send repeated with its key', () => {
  it('is one message, one job and one timeline entry, also when both arrive at once', async () => {
    const { api, queued, post } = await connected()
    await post(update('Привіт', { username: 'key_one' }))
    await post(update('Привіт', { chat: 701, username: 'key_two' }))
    const [first, second] = (await api.conversations.list({})).items.map((chat) => chat.id) as [string, string]
    const { id: contactId } = await api.conversations.createContact({ conversationId: first, name: 'Назар' })
    const messageCount = async () => (await api.conversations.messages({ conversationId: first })).items.length
    const activityCount = async () => (await api.timeline.list({ record: { contactId } })).items.length
    const before = await activityCount()

    const send = { conversationId: first, text: 'Вітаю', clientKey: randomUUID() }
    const results = await Promise.all([api.conversations.send(send), api.conversations.send(send)])
    const again = await api.conversations.send(send)
    expect(new Set([...results, again].map((r) => r.id)).size).toBe(1)
    expect(queued).toEqual([again.id])
    expect(await messageCount()).toBe(2)
    expect(await activityCount()).toBe(before + 1)

    // The key belongs to its chat.
    const other = await api.conversations.send({ ...send, conversationId: second })
    expect(other.id).not.toBe(again.id)
  })
})

describe('a reply that fails', () => {
  it('leaves the chat unanswered until one reaches them', async () => {
    const { api, messaging, accountId, post } = await connected()
    await post(update('Привіт', { chat: 403 }))
    const conversationId = (await api.conversations.list({})).items[0]?.id as string
    const waiting = async () => ({
      listed: (await api.conversations.list({ filter: 'unanswered' })).items.length,
      counted: (await api.conversations.counts()).unanswered,
    })

    const failed = await api.conversations.send({ conversationId, text: 'Ау' })
    expect(await waiting()).toEqual({ listed: 0, counted: 0 })
    await deliver(db, messaging, failed.id)
    expect(await waiting()).toEqual({ listed: 1, counted: 1 })

    // The same chat, now able to receive.
    await db.execute(sql`update conversation set external_chat_id = '404' where account_id = ${accountId}`)
    await api.conversations.retry({ id: failed.id })
    await deliver(db, messaging, failed.id)
    expect(await waiting()).toEqual({ listed: 0, counted: 0 })

    // A later reply that fails takes nothing back from the one that arrived.
    await db.execute(sql`update conversation set external_chat_id = '403' where account_id = ${accountId}`)
    const later = await api.conversations.send({ conversationId, text: 'Ще' })
    await deliver(db, messaging, later.id)
    expect(await waiting()).toEqual({ listed: 0, counted: 0 })
  })
})

describe('a token that stops working', () => {
  const reply = async (context: Awaited<ReturnType<typeof connected>>) => {
    await context.post(update('Привіт'))
    const [chat] = (await context.api.conversations.list({})).items
    await context.api.conversations.send({ conversationId: chat?.id as string, text: 'Добрий день' })
    return { chatId: chat?.id as string, messageId: context.queued.at(-1) as string }
  }
  const newestOf = async (context: Awaited<ReturnType<typeof connected>>, conversationId: string) =>
    (await context.api.conversations.messages({ conversationId })).items[0]

  it('marks the account when a send finds out, and can still be disconnected', async () => {
    const context = await connected()
    const { chatId, messageId } = await reply(context)
    // As after the encryption key has changed: what is stored no longer opens.
    await db.execute(sql`update integration_account set sealed_token = 'broken' where id = ${context.accountId}`)
    await deliver(db, context.messaging, messageId)
    expect(await newestOf(context, chatId)).toMatchObject({ status: 'failed', error: 'INVALID_TOKEN' })
    expect(await context.api.integrations.list()).toMatchObject([{ error: 'INVALID_TOKEN' }])

    await context.api.integrations.disconnect({ id: context.accountId })
    expect(await context.api.integrations.list()).toEqual([])
  })

  it('does not send a message queued so long that it was shown as failed', async () => {
    const context = await connected()
    const { chatId, messageId } = await reply(context)
    await db.execute(sql`update message set status_at = now() - interval '3 minutes' where id = ${messageId}`)
    const sends = () => calls.filter((c) => c.method === 'sendMessage' && c.token === context.token).length
    await deliver(db, context.messaging, messageId)
    expect(sends()).toBe(0)
    expect(await newestOf(context, chatId)).toMatchObject({ status: 'failed' })

    await context.api.conversations.retry({ id: messageId })
    await deliver(db, context.messaging, messageId)
    expect(sends()).toBe(1)
  })

  it('says a queued message was not sent because the account was disconnected', async () => {
    const context = await connected()
    const { chatId, messageId } = await reply(context)
    await context.api.integrations.disconnect({ id: context.accountId })
    await deliver(db, context.messaging, messageId)
    expect(await newestOf(context, chatId)).toMatchObject({ status: 'failed', error: 'DISCONNECTED' })
  })
})

describe('the simulator', () => {
  it('makes chats that behave like real ones, only when switched on', async () => {
    const { api, messaging } = await setUp()
    await expect(api.conversations.simulate({ sender: { name: 'Тест' }, text: 'x' })).rejects.toThrow('SIMULATOR_OFF')
    const { id } = await api.integrations.enableSimulator()
    expect((await api.integrations.enableSimulator()).id).toBe(id)
    await api.conversations.simulate({ sender: { name: 'Тест', username: 'test_user' }, text: 'Перше' })
    const conversationId = (await api.conversations.list({})).items[0]?.id as string
    await api.conversations.simulate({ conversationId, text: 'Друге' })
    const sent = await api.conversations.send({ conversationId, text: 'Відповідь' })
    await deliver(db, messaging, sent.id)
    expect((await api.conversations.messages({ conversationId })).items.map((m) => [m.body, m.status])).toEqual([
      ['Відповідь', 'sent'],
      ['Друге', 'received'],
      ['Перше', 'received'],
    ])
  })
})

describe('isolation', () => {
  it('keeps one workspace out of another’s chats and accounts', async () => {
    const ours = await connected()
    const theirs = await setUp()
    await ours.post(update('Таємне'))
    const conversationId = (await ours.api.conversations.list({})).items[0]?.id as string
    const sent = await ours.api.conversations.send({ conversationId, text: 'x' })
    const contact = await theirs.api.contacts.create({ name: 'Чужий' })
    const mine = await ours.api.contacts.create({ name: 'Наш' })
    const api = theirs.api

    expect((await api.conversations.list({})).items).toEqual([])
    expect(await api.conversations.counts()).toEqual({ unread: 0, unanswered: 0 })
    expect((await api.conversations.messages({ conversationId })).items).toEqual([])
    await expect(api.conversations.get({ id: conversationId })).rejects.toThrow('NOT_FOUND')
    await expect(api.conversations.send({ conversationId, text: 'x' })).rejects.toThrow('NOT_FOUND')
    await expect(api.conversations.retry({ id: sent.id })).rejects.toThrow('NOT_FOUND')
    await expect(api.conversations.link({ conversationId, contactId: contact.id })).rejects.toThrow('NOT_FOUND')
    await expect(ours.api.conversations.link({ conversationId, contactId: contact.id })).rejects.toThrow('NOT_FOUND')
    await expect(api.conversations.unlink({ id: conversationId })).rejects.toThrow('NOT_FOUND')
    await expect(api.conversations.createContact({ conversationId, name: 'x' })).rejects.toThrow('NOT_FOUND')
    await expect(api.integrations.disconnect({ id: ours.accountId })).rejects.toThrow('NOT_FOUND')
    await api.conversations.markRead({ id: conversationId })
    expect((await ours.api.conversations.get({ id: conversationId })).contactId).toBeNull()
    expect(mine.id).toBeTruthy()
  })

  it('refuses the live stream to anyone not signed in', async () => {
    const { app } = await setUp()
    expect((await app.inject('/events')).statusCode).toBe(401)
  })
})
