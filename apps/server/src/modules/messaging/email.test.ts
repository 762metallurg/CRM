import { randomUUID } from 'node:crypto'
import { googleScopes } from '@nytka/shared'
import { and, asc, eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { gmailAdapter } from '../../integrations/gmail/adapter.ts'
import { loadConfig } from '../../platform/config.ts'
import { createDb } from '../../platform/db.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { type FakeMail, parseRaw } from '../../test/fake-gmail.ts'
import { createFakeGoogle, fakeClient } from '../../test/fake-google.ts'
import { testMember, testWorkspace } from '../../test/workspace.ts'
import { createGoogle, syncAccount } from '../google/index.ts'
import { googleAccount } from '../google/schema.ts'
import { activity } from '../timeline/schema.ts'
import { deliver } from './delivery.ts'
import { closeGoogleAccount, saveGoogleAccount } from './google-accounts.ts'
import { createMessaging } from './runtime.ts'
import { conversation, mailSyncedAddress, message } from './schema.ts'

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

const day = 86_400_000
const ago = (ms: number) => new Date(Date.now() - ms)
const address = (name: string) => `${name}-${randomUUID().slice(0, 8)}@client.example`

/** A workspace with a connected Google account, as the consent screen would leave it. */
async function setUp() {
  const own = `${randomUUID()}@gmail.example`
  const config = loadConfig({
    APP_URL: 'http://crm.example',
    GOOGLE_CLIENT_ID: fakeClient.id,
    GOOGLE_CLIENT_SECRET: fakeClient.secret,
    GOOGLE_ALLOWED_EMAILS: own,
    GOOGLE_API_URL: fakeUrl,
  })
  const queued: string[] = []
  const messaging = createMessaging(config, {
    sendMessage: async (_tx, id) => {
      queued.push(id)
    },
  })
  const workspace = await testWorkspace(db, 'Олексій', messaging, config)
  const google = createGoogle(db, config, messaging)

  // The grant: the fake's consent screen and token endpoint.
  const redirect = 'http://crm.example/oauth/google/callback'
  const back = new URL(
    fake.approve(
      `http://fake/?redirect_uri=${redirect}&code_challenge=${'47DEQpj8HBSa-_TImW-5JCeuQeRkm5NMpJWZG3hSuFU'}&scope=openid`,
      { email: own, scopes: Object.values(googleScopes) },
    ),
  )
  const tokens = (await (
    await fetch(`${fakeUrl}/token`, {
      method: 'POST',
      body: new URLSearchParams({
        client_id: fakeClient.id,
        client_secret: fakeClient.secret,
        grant_type: 'authorization_code',
        code: back.searchParams.get('code') as string,
        code_verifier: '',
        redirect_uri: redirect,
      }),
    })
  ).json()) as { refresh_token: string }
  const { id: accountId } = await db.transaction((tx) =>
    saveGoogleAccount(tx, {
      workspaceId: workspace.workspaceId,
      email: own,
      seal: (id) => messaging.box.seal(tokens.refresh_token, id),
    }),
  )
  await db
    .insert(googleAccount)
    .values({ accountId, workspaceId: workspace.workspaceId, scopes: Object.values(googleScopes) })

  const box = Object.assign(fake.account(own), { queries: [] as string[], fetched: [] as string[] })
  const sync = () => syncAccount(db, { google, messaging }, accountId)
  const addContact = (name: string, ...emails: string[]) =>
    workspace.api.contacts.create({ name, channels: emails.map((value) => ({ kind: 'email', value })) })
  const mail = (values: Partial<FakeMail> & Pick<FakeMail, 'from' | 'to'>) => {
    const id = randomUUID().replaceAll('-', '')
    const one = { id, threadId: `t-${id}`, subject: 'Пропозиція', text: 'Добрий день', sentAt: ago(day), ...values }
    box.mail.push(one)
    return one
  }
  const chats = async () => (await workspace.api.conversations.list({})).items
  const messages = async (conversationId: string) =>
    (await workspace.api.conversations.messages({ conversationId })).items
  const send = async () => {
    for (const id of queued.splice(0)) await deliver(db, messaging, id)
  }
  return { ...workspace, own, google, messaging, accountId, box, sync, addContact, mail, chats, messages, send, queued }
}

describe('copying mail', () => {
  it('asks only for contacts’ addresses and keeps only mail that is really to or from one', async () => {
    const { own, box, sync, addContact, mail, chats, messages, api } = await setUp()
    const olena = address('olena')
    const { id: contactId } = await addContact('Олена', olena, own)
    const wanted = mail({ from: `"Олена К." <${olena}>`, to: own })
    mail({ from: 'stranger@elsewhere.example', to: own })
    // The search is loose: an address that only contains the contact's one is somebody else.
    mail({ from: `x${olena}`, to: own })
    // Nor does a name that looks like it make the sender the contact.
    mail({ from: `"<${olena}>" <impostor@evil.example>`, to: own })
    mail({ from: olena, to: own, labels: ['SPAM'] })
    mail({ from: olena, to: own, sentAt: ago(31 * day) })

    await sync()
    for (const query of box.queries) {
      expect(query).toMatch(/^\{from:\S+ to:\S+ cc:\S+ bcc:\S+\} after:\d+$/)
      expect(query).not.toContain(own)
    }
    const [chat, ...others] = await chats()
    expect(others).toEqual([])
    expect(chat).toMatchObject({
      provider: 'google',
      contactId,
      subject: 'Пропозиція',
      unread: 0,
      lastDirection: 'in',
    })
    expect((await messages(chat?.id as string)).map((one) => one.body)).toEqual(['Добрий день'])
    const timeline = await api.timeline.list({ record: { contactId } })
    const entry = timeline.items.find((item) => item.type === 'message')
    expect(entry?.occurredAt.getTime()).toBe(wanted.sentAt.getTime())
    // Older than the contact itself, so below "created".
    expect(timeline.items.at(-1)?.type).toBe('message')
  })

  it('never searches when no contact has an address', async () => {
    const { box, sync, addContact, mail, chats } = await setUp()
    await addContact('Без пошти')
    mail({ from: 'a@b.example', to: 'c@d.example' })
    await sync()
    expect(box.queries).toEqual([])
    expect(await chats()).toEqual([])
    const adapter = gmailAdapter(
      loadConfig({ GOOGLE_CLIENT_ID: 'a', GOOGLE_CLIENT_SECRET: 'b', GOOGLE_ALLOWED_EMAILS: 'c@d.example' })
        .google as never,
    )
    const none = await adapter.find('token', { addresses: ['a b@c.example', 'x@y} {from:z'], after: new Date() })
    expect(none).toEqual({ ids: [], nextPageToken: null })
  })

  it('gives each new address its own first copy, counts only new mail as unread, and saves it once', async () => {
    const { own, box, sync, addContact, mail, chats, messages } = await setUp()
    const first = address('first')
    const second = address('second')
    await addContact('Перший', first)
    const thread = mail({ from: first, to: own, sentAt: ago(5 * day), text: 'давно' })
    mail({ from: second, to: own, sentAt: ago(20 * day) })
    await sync()
    expect(await chats()).toHaveLength(1)

    await addContact('Другий', second)
    mail({ from: first, to: own, threadId: thread.threadId, sentAt: new Date(), text: 'нове' })
    await sync()
    await sync()
    const list = await chats()
    expect(list.map((chat) => chat.unread)).toEqual([1, 0])
    expect((await messages(list[0]?.id as string)).map((one) => one.body)).toEqual(['нове', 'давно'])
    // Nothing was fetched twice.
    expect(new Set(box.fetched).size).toBe(box.fetched.length)
  })

  it('counts every new letter of a thread and names it after the first', async () => {
    const { own, sync, addContact, mail, chats } = await setUp()
    const from = address('two')
    await addContact('Двоє', from)
    const first = mail({ from: `"Перший Підпис" <${from}>`, to: own, subject: 'Договір', sentAt: ago(2 * day) })
    mail({ from: `"Пізніший" <${from}>`, to: own, threadId: first.threadId, subject: 'Re: Договір', sentAt: ago(day) })
    await sync()
    // Copied for the first time: named after the first letter, and nothing is unread.
    expect(await chats()).toMatchObject([{ subject: 'Договір', unread: 0 }])
    for (const minutes of [2, 1]) mail({ from, to: own, threadId: first.threadId, sentAt: ago(minutes * 60_000) })
    await sync()
    expect(await chats()).toMatchObject([{ subject: 'Договір', unread: 2 }])
  })

  it('does not mark unread what is older than our last answer, however late it turns up', async () => {
    const { own, sync, addContact, mail, chats, messages } = await setUp()
    const from = address('slow')
    await addContact('Повільно', from)
    const first = mail({ from, to: own, sentAt: ago(day) })
    await sync()
    const threadId = first.threadId
    mail({ from: own, to: from, threadId, labels: ['SENT'], sentAt: ago(10 * 60_000), text: 'відповідь' })
    await sync()
    mail({ from, to: own, threadId, sentAt: ago(30 * 60_000), text: 'запізнілий' })
    await sync()
    const [chat] = await chats()
    expect(chat).toMatchObject({ unread: 0, lastDirection: 'out' })
    expect(await messages(chat?.id as string)).toHaveLength(3)
  })

  it('looks again at what it passed over once another address is saved', async () => {
    const { own, sync, addContact, mail, chats } = await setUp()
    const first = address('first')
    const later = `x${first}`
    await addContact('Перший', first)
    // The loose search finds it for the first address, which it is not from.
    mail({ from: later, to: own })
    await sync()
    expect(await chats()).toEqual([])
    await addContact('Пізніший', later)
    await sync()
    expect(await chats()).toHaveLength(1)
  })

  it('drops control characters from the threading headers', async () => {
    const { own, sync, addContact, mail, accountId } = await setUp()
    const from = address('crafted')
    await addContact('Дивний', from)
    mail({ from, to: own, messageId: '<a\0b@x>', inReplyTo: '<c\u0001@x>', references: '<d\0@x> <e@x>' })
    await sync()
    const [row] = await db
      .select({ id: message.rfcMessageId, inReplyTo: message.inReplyTo, references: message.rfcReferences })
      .from(message)
      .innerJoin(conversation, eq(conversation.id, message.conversationId))
      .where(eq(conversation.accountId, accountId))
    expect(row).toEqual({ id: '<ab@x>', inReplyTo: '<c@x>', references: ['<d@x>', '<e@x>'] })
  })

  it('goes on over several runs when there is more than one run may fetch', async () => {
    const { own, sync, addContact, mail, accountId } = await setUp()
    const busy = address('busy')
    await addContact('Багато', busy)
    for (let i = 0; i < 130; i++) mail({ from: busy, to: own, sentAt: ago(day + i * 1000) })
    const count = async () => {
      const [row] = await db
        .select({ n: sql<number>`count(*)::int` })
        .from(message)
        .innerJoin(conversation, eq(conversation.id, message.conversationId))
        .where(eq(conversation.accountId, accountId))
      return row?.n
    }
    const marked = () => db.select().from(mailSyncedAddress).where(eq(mailSyncedAddress.accountId, accountId))
    await sync()
    expect(await count()).toBe(80)
    // The oldest go first.
    const [oldest] = await db
      .select({ at: sql<string>`min(${message.sentAt})` })
      .from(message)
      .innerJoin(conversation, eq(conversation.id, message.conversationId))
      .where(eq(conversation.accountId, accountId))
    expect(Date.parse(oldest?.at as string)).toBeLessThan(Date.now() - day - 128_000)
    expect(await marked()).toEqual([])
    await sync()
    expect(await count()).toBe(130)
    expect(await marked()).toHaveLength(1)
  }, 30_000)

  it('shows mail sent from Gmail as outgoing, as plain text, without the quoted history', async () => {
    const { own, sync, addContact, mail, chats, messages } = await setUp()
    const to = address('client')
    await addContact('Клієнт', to)
    const html =
      '<html><head><style>p{}</style></head><body><p>Ціна &amp; строки</p><script>alert(1)</script><p>Так<br>ні</p></body></html>'
    mail({
      from: own,
      to,
      labels: ['SENT'],
      subject: '=?UTF-8?B?0KbRltC90LA=?=',
      sentAt: ago(2 * day),
      payload: { mimeType: 'text/html', body: { data: Buffer.from(html).toString('base64url') } },
    })
    mail({
      from: to,
      to: own,
      text: 'Дякую!\n\nпн, 1 груд. 2026 р. о 10:00 Я <me@x.example> пише:\n> Ціна\n>\n> строки',
    })
    // A windows-1251 letter whose bytes are not UTF-8.
    mail({
      from: to,
      to: own,
      sentAt: ago(3 * day),
      payload: {
        mimeType: 'multipart/mixed',
        parts: [
          {
            mimeType: 'text/plain',
            headers: [{ name: 'Content-Type', value: 'text/plain; charset="windows-1251"' }],
            body: { data: Buffer.from([0xcf, 0xf0, 0xe8, 0xe2, 0xb3, 0xf2, 0x00]).toString('base64url') },
          },
          { mimeType: 'text/plain', filename: 'a.txt', body: { data: Buffer.from('вкладення').toString('base64url') } },
        ],
      },
    })
    // A body too large to come with its message is fetched by itself.
    mail({
      from: to,
      to: own,
      sentAt: ago(4 * day),
      payload: { mimeType: 'text/plain', body: { attachmentId: 'big', size: 12 } },
      attachments: { big: 'Довгий лист' },
    })
    await sync()
    const all = await Promise.all((await chats()).map(async (chat) => ({ chat, items: await messages(chat.id) })))
    const bodies = all.flatMap(({ items }) => items.map((one) => [one.direction, one.body, one.subject]))
    expect(bodies).toContainEqual(['out', 'Ціна & строки\n\nТак\nні', 'Ціна'])
    expect(bodies).toContainEqual(['in', 'Дякую!', 'Пропозиція'])
    expect(bodies).toContainEqual(['in', 'Привіт', 'Пропозиція'])
    expect(bodies).toContainEqual(['in', 'Довгий лист', 'Пропозиція'])
  })

  it('saves nothing once the account is disconnected', async () => {
    const context = await setUp()
    const { own, sync, addContact, mail, chats, messaging, workspaceId, accountId } = context
    const from = address('late')
    await addContact('Пізно', from)
    mail({ from, to: own })
    const adapter = messaging.email?.adapter as NonNullable<typeof messaging.email>['adapter']
    const get = adapter.get
    // Disconnected while the message is being fetched.
    const { setup } = context.google
    if (!setup) throw new Error('Google is not set up')
    setup.mail.get = async (token, id) => {
      const email = await get(token, id)
      await closeGoogleAccount(db, workspaceId, accountId)
      return email
    }
    await sync()
    expect(await chats()).toEqual([])
    expect(await db.select().from(mailSyncedAddress).where(eq(mailSyncedAddress.accountId, accountId))).toEqual([])
  })
})

describe('what a member sees', () => {
  it('reads and answers mail with contacts, and nothing else copied from Google', async () => {
    const t = await setUp()
    const known = address('known')
    const gone = address('gone')
    const loose = address('loose')
    const { id: knownId } = await t.addContact('Відомий', known)
    const { id: goneId } = await t.addContact('Видалений', gone)
    await t.addContact('Відчеплений', loose)
    for (const from of [known, gone, loose]) t.mail({ from, to: t.own, subject: from })
    await t.sync()
    const all = await t.chats()
    const chatOf = (subject: string) => all.find((chat) => chat.subject === subject)?.id as string
    await t.api.contacts.delete({ ids: [goneId] })
    await t.api.conversations.unlink({ id: chatOf(loose) })

    const member = await testMember(db, t.workspaceId, 'Софія', t.messaging)
    const { api } = member
    expect((await api.conversations.list({})).items.map((chat) => chat.subject)).toEqual([known])
    expect(await api.conversations.counts()).toEqual({ unread: 0, unanswered: 1 })
    for (const conversationId of [chatOf(gone), chatOf(loose)]) {
      await expect(api.conversations.get({ id: conversationId })).rejects.toThrow('NOT_FOUND')
      expect((await api.conversations.messages({ conversationId })).items).toEqual([])
      await expect(api.conversations.send({ conversationId, text: 'x' })).rejects.toThrow('NOT_FOUND')
      await expect(api.conversations.link({ conversationId, contactId: knownId })).rejects.toThrow('NOT_FOUND')
      await expect(api.conversations.createContact({ conversationId, name: 'x' })).rejects.toThrow('NOT_FOUND')
    }
    expect((await t.api.conversations.list({})).items).toHaveLength(3)

    // Unlinking would take the thread from the whole team.
    await expect(api.conversations.unlink({ id: chatOf(known) })).rejects.toThrow('FORBIDDEN')
    await api.conversations.send({ conversationId: chatOf(known), text: 'відповідь' })
    await t.send()
    expect(t.box.sent).toHaveLength(1)
  })
})

describe('mail with an address the owner has not vouched for', () => {
  async function team() {
    const t = await setUp()
    const member = await testMember(db, t.workspaceId, 'Софія', t.messaging)
    const { api } = member
    const subjects = async () => (await api.conversations.list({})).items.map((chat) => chat.subject)
    async function hidden(conversationId: string, contactId: string) {
      await expect(api.conversations.get({ id: conversationId })).rejects.toThrow('NOT_FOUND')
      expect((await api.conversations.messages({ conversationId })).items).toEqual([])
      await expect(api.conversations.send({ conversationId, text: 'x' })).rejects.toThrow('NOT_FOUND')
      await expect(api.conversations.link({ conversationId, contactId })).rejects.toThrow('NOT_FOUND')
      expect((await api.conversations.list({ contactId })).items.map((chat) => chat.id)).not.toContain(conversationId)
      const entries = (await api.timeline.list({ record: { contactId } })).items
      expect(entries.filter((item) => item.conversationId === conversationId)).toEqual([])
    }
    return { ...t, member, subjects, hidden }
  }

  it('is not shown for a member’s contact, not even as a count or a time of activity', async () => {
    const t = await team()
    const doctor = address('doctor')
    t.mail({ from: doctor, to: t.own, subject: 'Аналізи' })
    const { id } = await t.member.api.contacts.create({ name: 'Лікар', channels: [{ kind: 'email', value: doctor }] })
    await t.sync()
    const before = (await t.member.api.contacts.get({ id })).lastActivityAt
    t.mail({ from: doctor, to: t.own, subject: 'Ще', sentAt: new Date() })
    await t.sync()

    expect(await t.chats()).toHaveLength(2)
    expect(await t.subjects()).toEqual([])
    expect(await t.member.api.conversations.counts()).toEqual({ unread: 0, unanswered: 0 })
    expect((await t.member.api.contacts.get({ id })).lastActivityAt).toEqual(before)
    const [chat] = await t.chats()
    await t.hidden(chat?.id as string, id)

    const [channel] = (await t.api.contacts.get({ id })).channels
    await t.api.contacts.shareChannel({ contactId: id, channelId: channel?.id as string })
    expect((await t.subjects()).sort()).toEqual(['Аналізи', 'Ще'])
  })

  it('stays hidden when the thread is linked to another contact, or the address is on the owner’s', async () => {
    const t = await team()
    const doctor = address('doctor')
    const client = address('client')
    const { id: clientId } = await t.addContact('Клієнт', client)
    await t.member.api.contacts.addChannel({ contactId: clientId, kind: 'email', value: doctor })
    t.mail({ from: doctor, to: t.own, subject: 'Аналізи' })
    await t.sync()
    const [chat] = await t.chats()
    expect(await t.subjects()).toEqual([])
    await t.hidden(chat?.id as string, clientId)
    const other = await t.addContact('Інший', address('other'))
    await t.api.conversations.link({ conversationId: chat?.id as string, contactId: other.id })
    await t.hidden(chat?.id as string, other.id)
  })

  it('takes a whole thread from members once it is forwarded to such an address', async () => {
    const t = await team()
    const doctor = address('doctor')
    const client = address('client')
    const { id: clientId } = await t.addContact('Клієнт', client)
    const first = t.mail({ from: client, to: t.own, subject: 'Договір' })
    await t.sync()
    expect(await t.subjects()).toEqual(['Договір'])
    const [chat] = await t.chats()

    await t.member.api.contacts.create({ name: 'Лікар', channels: [{ kind: 'email', value: doctor }] })
    t.mail({ from: t.own, to: doctor, subject: 'Fwd', text: 'особисте', threadId: first.threadId, sentAt: new Date() })
    await t.sync()
    expect(await t.messages(chat?.id as string)).toHaveLength(2)
    expect(await t.subjects()).toEqual([])
    await t.hidden(chat?.id as string, clientId)
  })

  it('shows a member their own letter to their own contact, and no answer to it until it is shared', async () => {
    const t = await team()
    const lead = address('lead')
    const { id } = await t.member.api.contacts.create({ name: 'Новий', channels: [{ kind: 'email', value: lead }] })
    const input = { contactId: id, to: lead, subject: 'Вітаю', text: 'Добрий день', clientKey: randomUUID() }
    const { conversationId } = await t.member.api.email.send(input)
    expect(await t.subjects()).toEqual(['Вітаю'])
    await t.send()
    t.mail({ from: lead, to: t.own, subject: 'Re: Вітаю', threadId: t.box.mail.at(-1)?.threadId, sentAt: new Date() })
    await t.sync()
    await t.hidden(conversationId, id)
  })
})

describe('sending', () => {
  it('sends a new email once, with encoded headers, and the copy in the mailbox is not a second one', async () => {
    const { own, api, box, sync, addContact, chats, messages, send } = await setUp()
    const to = address('new')
    const { id: contactId } = await addContact('Нова', to)
    const clientKey = randomUUID()
    const input = {
      contactId,
      to,
      subject: `Рахунок за грудень: ${'дуже довга тема '.repeat(8)}\r\nBcc: x@evil.example`,
      text: 'Вітаю!\nОсь рахунок.',
      clientKey,
    }
    const first = await api.email.send(input)
    expect(await api.email.send(input)).toEqual(first)
    await send()
    await sync()
    await sync()

    expect(box.sent).toHaveLength(1)
    const { raw } = box.sent[0] as { raw: string }
    const head = raw.slice(0, raw.indexOf('\r\n\r\n'))
    expect(head).not.toMatch(/^Bcc:/m)
    // biome-ignore lint/suspicious/noControlCharactersInRegex: the point is that only ASCII is there
    expect(head).toMatch(/^[\x00-\x7f]*$/)
    for (const line of head.split('\r\n')) expect(line.length).toBeLessThanOrEqual(85)
    expect(parseRaw(raw)).toMatchObject({ headers: { From: own, To: to }, text: 'Вітаю!\r\nОсь рахунок.' })

    const list = await chats()
    expect(list).toHaveLength(1)
    expect(list[0]).toMatchObject({ id: first.conversationId, contactId, lastDirection: 'out', unread: 0 })
    const items = await messages(first.conversationId)
    expect(items.map((one) => [one.direction, one.status, one.toAddresses])).toEqual([['out', 'sent', [to]]])
    // The same attempt after the thread got its id is still the same email.
    expect(await api.email.send(input)).toEqual(first)
    await send()
    expect(box.sent).toHaveLength(1)
  })

  it('answers to the Reply-To address, and says so beforehand', async () => {
    const { own, api, box, sync, addContact, mail, chats, send } = await setUp()
    const from = address('form')
    const elsewhere = 'sales+deals@client.example'
    await addContact('Форма', from)
    mail({ from, to: own, replyTo: `"Відділ" <${elsewhere}>` })
    await sync()
    const id = (await chats())[0]?.id as string
    expect((await api.conversations.get({ id })).reply).toEqual({ to: [elsewhere], insteadOf: from })
    await api.conversations.send({ conversationId: id, text: 'Так', clientKey: randomUUID() })
    await send()
    expect(parseRaw(box.sent[0]?.raw as string).headers.To).toBe(elsewhere)
  })

  it.each(['пошта@укр.укр', 'own'])('passes over a Reply-To it should not use (%s)', async (kind) => {
    const { own, api, box, sync, addContact, mail, chats, send } = await setUp()
    const from = address('odd')
    await addContact('Дивна', from)
    mail({ from, to: own, replyTo: kind === 'own' ? own : kind })
    await sync()
    const id = (await chats())[0]?.id as string
    expect((await api.conversations.get({ id })).reply).toEqual({ to: [from], insteadOf: null })
    await api.conversations.send({ conversationId: id, text: 'Так', clientKey: randomUUID() })
    await send()
    expect(parseRaw(box.sent[0]?.raw as string).headers.To).toBe(from)
  })

  it('writes to any saved address that can stand in a header, and to no other', async () => {
    const { api, box, addContact, send } = await setUp()
    // Saved on contacts alike; only the first is ASCII.
    const odd = `a..b-${randomUUID().slice(0, 8)}@client.example`
    const cyrillic = 'олена@пошта.укр'
    const { id: contactId } = await addContact('Адреси', odd, cyrillic)
    const letter = { contactId, subject: 's', text: 't' }
    await api.email.send({ ...letter, to: odd, clientKey: randomUUID() })
    await send()
    expect(parseRaw(box.sent[0]?.raw as string).headers.To).toBe(odd)
    for (const to of [cyrillic, `${odd}\r\nBcc: x@evil.example`, `${odd},x@evil.example`]) {
      await expect(api.email.send({ ...letter, to, clientKey: randomUUID() })).rejects.toThrow('invalid_format')
    }
  })

  it('fetches a new token when Gmail refuses the one it had', async () => {
    const { api, box, addContact, messages, send } = await setUp()
    const to = address('expired')
    const { id: contactId } = await addContact('Токен', to)
    box.sendStatus = 401
    const tokens = () => fake.calls.filter((call) => call === 'POST /token').length
    const { conversationId } = await api.email.send({ contactId, to, subject: 's', text: 't', clientKey: randomUUID() })
    const before = tokens()
    await send()
    expect((await messages(conversationId))[0]).toMatchObject({ status: 'failed', error: 'INVALID_TOKEN' })
    // One for the attempt, and a fresh one for the next.
    expect(tokens() - before).toBe(2)
  })

  it('refuses an address the contact does not have', async () => {
    const { api, addContact } = await setUp()
    const { id: contactId } = await addContact('Хтось', address('a'))
    await expect(
      api.email.send({ contactId, to: 'else@evil.example', subject: 's', text: 't', clientKey: randomUUID() }),
    ).rejects.toThrow('UNKNOWN_ADDRESS')
  })

  it.each([false, true])('replies in the thread (Gmail replaces the Message-ID: %s)', async (rewrites) => {
    const { own, api, box, sync, addContact, mail, chats, messages, send } = await setUp()
    box.rewritesMessageId = rewrites
    const from = address('ask')
    await addContact('Запит', from)
    const asked = mail({ from, to: own, subject: 'Питання', messageId: '<q1@client.example>' })
    await sync()
    const [chat] = await chats()
    const conversationId = chat?.id as string
    // Longer than a chat message may be.
    await api.conversations.send({ conversationId, text: 'так '.repeat(2000), clientKey: randomUUID() })
    await send()
    await sync()

    const { headers } = parseRaw(box.sent[0]?.raw as string)
    expect(headers).toMatchObject({ To: from, 'In-Reply-To': '<q1@client.example>', References: '<q1@client.example>' })
    expect(headers.Subject).toBe(`=?UTF-8?B?${Buffer.from('Re: Питання').toString('base64')}?=`)
    expect(box.sent[0]?.threadId).toBe(asked.threadId)
    expect(await messages(conversationId)).toHaveLength(2)

    await api.conversations.send({ conversationId, text: 'І ще', clientKey: randomUUID() })
    await send()
    const second = parseRaw(box.sent[1]?.raw as string).headers
    expect(second.To).toBe(from)
    const firstId = rewrites ? `<${box.sent[0]?.id}@mail.gmail.example>` : headers['Message-ID']
    expect(second['In-Reply-To']).toBe(firstId)
    expect(second.References).toContain(`<q1@client.example> ${firstId}`)
  })

  it.each([false, true])('recognises its own email copied before the send is recorded (%s)', async (rewrites) => {
    const context = await setUp()
    const { api, box, sync, addContact, chats, messages, send, google } = context
    box.rewritesMessageId = rewrites
    const to = address('race')
    const { id: contactId } = await addContact('Гонка', to)
    const setup = google.setup
    if (!setup || !context.messaging.email) throw new Error('Google is not set up')
    const { adapter } = context.messaging.email
    const real = adapter.send
    // A whole sync runs between Gmail taking the email and the answer arriving.
    adapter.send = async (token, email) => {
      const sent = await real(token, email)
      await sync()
      return sent
    }
    const { conversationId } = await api.email.send({
      contactId,
      to,
      subject: 'Тема',
      text: 'Текст',
      clientKey: randomUUID(),
    })
    await send()
    await sync()
    const list = await chats()
    expect(list.map((chat) => chat.id)).toEqual([conversationId])
    expect((await messages(conversationId)).map((one) => one.status)).toEqual(['sent'])
    expect(box.sent).toHaveLength(1)
  })

  it('shows a refused send as failed and leaves trying again to the sender', async () => {
    const { api, box, addContact, messages, send } = await setUp()
    const to = address('down')
    const { id: contactId } = await addContact('Збій', to)
    box.sendStatus = 500
    const { id, conversationId } = await api.email.send({
      contactId,
      to,
      subject: 'Тема',
      text: 'Текст',
      clientKey: randomUUID(),
    })
    await send()
    expect((await messages(conversationId))[0]).toMatchObject({ status: 'failed', error: 'UNAVAILABLE' })
    expect(box.sent).toHaveLength(0)
    await api.conversations.retry({ id })
    await send()
    expect((await messages(conversationId))[0]).toMatchObject({ status: 'sent' })
    expect(box.sent).toHaveLength(1)
  })
})

describe('the simulator', () => {
  it('makes up email threads and sends nothing', async () => {
    const workspace = await testWorkspace(db)
    const { api, messaging } = workspace
    const { id: contactId } = await api.contacts.create({
      name: 'Демо',
      channels: [{ kind: 'email', value: 'demo@client.example' }],
    })
    await expect(api.email.simulate({ contactId, subject: 'Тема', text: 'Привіт' })).rejects.toThrow('SIMULATOR_OFF')
    await api.integrations.enableSimulator()
    const { conversationId } = await api.email.simulate({ contactId, subject: 'Тема', text: 'Привіт' })
    await api.conversations.simulate({ conversationId, text: 'Ще раз' })
    await api.conversations.send({ conversationId, text: 'Відповідь' })
    const composed = await api.email.send({
      contactId,
      to: 'demo@client.example',
      subject: 'Нова',
      text: 'Лист',
      clientKey: randomUUID(),
    })
    const rows = await db
      .select({ id: message.id })
      .from(message)
      .where(and(eq(message.workspaceId, workspace.workspaceId), eq(message.status, 'pending')))
      .orderBy(asc(message.id))
    for (const row of rows) await deliver(db, messaging, row.id)
    expect((await api.conversations.get({ id: conversationId })).subject).toBe('Тема')
    const items = (await api.conversations.messages({ conversationId })).items
    expect(items.map((one) => [one.direction, one.status, one.subject])).toEqual([
      ['out', 'sent', null],
      ['in', 'received', 'Re: Тема'],
      ['in', 'received', 'Тема'],
    ])
    expect((await api.conversations.messages({ conversationId: composed.conversationId })).items[0]?.status).toBe(
      'sent',
    )
    const entries = await db.select().from(activity).where(eq(activity.contactId, contactId))
    expect(entries.filter((entry) => entry.type === 'message')).toHaveLength(4)

    // A new contact made from an email thread gets the address, not a Telegram handle.
    await api.conversations.unlink({ id: conversationId })
    const made = await api.conversations.createContact({ conversationId, name: 'Копія' })
    const record = await api.contacts.get({ id: made.id })
    expect(record.channels.map((one) => [one.kind, one.value])).toEqual([['email', 'demo@client.example']])
  })
})
