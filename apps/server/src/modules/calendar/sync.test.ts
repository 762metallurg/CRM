import { randomUUID } from 'node:crypto'
import { googleScopes } from '@nytka/shared'
import { eq } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { loadConfig } from '../../platform/config.ts'
import { createDb } from '../../platform/db.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { expireSyncTokens, type FakeEvent } from '../../test/fake-calendar.ts'
import { createFakeGoogle, fakeClient } from '../../test/fake-google.ts'
import { testMember, testWorkspace } from '../../test/workspace.ts'
import { connectGoogle } from '../google/account.ts'
import { createGoogle } from '../google/runtime.ts'
import { googleAccount } from '../google/schema.ts'
import { syncAccount } from '../google/sync.ts'
import { createMessaging } from '../messaging/index.ts'
import { upcomingMeetings } from './queries.ts'
import { calendarEvent } from './schema.ts'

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

const hour = 3_600_000
const at = (days: number, hours = 12) =>
  new Date(new Date().setUTCHours(hours, 0, 0, 0) + days * 24 * hour).toISOString()
const dayAt = (days: number) => at(days).slice(0, 10)

const meeting = (id: string, days: number, extra: Record<string, unknown> = {}): FakeEvent => ({
  id,
  status: 'confirmed',
  summary: id,
  htmlLink: `https://calendar.google.com/event?eid=${id}`,
  start: { dateTime: at(days) },
  end: { dateTime: at(days, 13) },
  ...extra,
})
const withPeople = (...emails: string[]) => ({
  attendees: emails.map((email) => ({ email, responseStatus: 'accepted' })),
})

/** A workspace with a connected calendar, synced as the job would do it. */
async function setUp(events: FakeEvent[] = []) {
  const email = `${randomUUID()}@gmail.example`
  const config = loadConfig({
    GOOGLE_CLIENT_ID: fakeClient.id,
    GOOGLE_CLIENT_SECRET: fakeClient.secret,
    GOOGLE_ALLOWED_EMAILS: email,
    GOOGLE_API_URL: fakeUrl,
  })
  const messaging = createMessaging(config)
  const google = createGoogle(db, config, messaging)
  const workspace = await testWorkspace(db, 'Олексій', messaging, config)
  const box = fake.account(email)
  box.events.push(...events)
  const ctx = { db, workspaceId: workspace.workspaceId, userId: workspace.userId, role: 'owner' as const }

  async function connect(scopes: string[] = [googleScopes.calendar]) {
    const verifier = randomUUID()
    const redirectUri = 'http://crm.example/oauth/google/callback'
    const challenge = (await import('../../integrations/google/oauth.ts')).challengeOf(verifier)
    const consentUrl = `http://fake/?redirect_uri=${encodeURIComponent(redirectUri)}&code_challenge=${challenge}`
    const back = new URL(fake.approve(consentUrl, { email, scopes }))
    const code = back.searchParams.get('code') as string
    const result = await connectGoogle(ctx, { google, messaging }, { code, verifier, redirectUri })
    expect(result).toBe('connected')
  }
  await connect()
  const account = (await workspace.api.google.status()).account as { id: string }

  async function sync() {
    await syncAccount(db, { google, messaging }, account.id)
    const [state] = await db.select().from(googleAccount).where(eq(googleAccount.accountId, account.id))
    expect(state?.calendarError).toBeNull()
  }
  const list = () => workspace.api.calendar.list({ from: dayAt(-30), to: dayAt(30) })
  const titles = async () => (await list()).map((row) => row.title)
  const contact = (name: string, address: string) =>
    workspace.api.contacts.create({ name, channels: [{ kind: 'email', value: address }] })
  const timeline = async (contactId: string) =>
    (await workspace.api.timeline.list({ record: { contactId } })).items.filter((item) => item.type === 'meeting')

  return { ...workspace, box, email, google, messaging, account, connect, sync, list, titles, contact, timeline }
}

describe('copying meetings', () => {
  it('keeps every meeting of the window, with or without a contact, and pages through them', async () => {
    const t = await setUp([
      meeting('alone', 1),
      meeting('long ago', -60),
      meeting('far ahead', 400),
      meeting('focus', 2, { eventType: 'focusTime' }),
      meeting('refused', 2, { attendees: [{ email: 'me@gmail.example', self: true, responseStatus: 'declined' }] }),
      meeting('offsite', 3, {
        start: { date: dayAt(3) },
        end: { date: dayAt(5) },
        hangoutLink: 'javascript:alert(1)',
        conferenceData: { entryPoints: [{ entryPointType: 'video', uri: 'https://meet.google.com/abc' }] },
      }),
      meeting('weekly_1', 4),
      meeting('weekly_2', 11),
    ])
    t.box.calendarPageSize = 2
    await t.sync()
    expect(await t.titles()).toEqual(['alone', 'offsite', 'weekly_1', 'weekly_2'])
    const offsite = (await t.list())[1]
    expect(offsite).toMatchObject({
      allDay: true,
      meetingUrl: 'https://meet.google.com/abc',
      startsAt: new Date(`${dayAt(3)}T00:00:00Z`),
      endsAt: new Date(`${dayAt(5)}T00:00:00Z`),
      test: false,
      contacts: [],
    })
  })

  it('applies later changes: a new time, a cancellation and a removal', async () => {
    const t = await setUp([meeting('moves', 1), meeting('cancelled', 2), meeting('deleted', 3)])
    await t.sync()
    t.box.events.splice(
      0,
      3,
      meeting('moves', 5, { summary: 'moved' }),
      meeting('cancelled', 2, { status: 'cancelled' }),
    )
    await t.sync()
    expect(await t.titles()).toEqual(['moved'])
  })

  it('starts over when the sync token is refused, dropping what is gone', async () => {
    const t = await setUp([meeting('stays', 1), meeting('goes', 2), meeting('yesterday', -2)])
    await t.sync()
    // Removed while the token was lost: no list of changes will ever mention it.
    t.box.events.splice(1, 1)
    expireSyncTokens(t.box)
    await t.sync()
    expect(await t.titles()).toEqual(['yesterday', 'stays'])
  })

  it('copies everything again after a day, so that the window moves on', async () => {
    const t = await setUp([meeting('soon', 1)])
    await t.sync()
    const where = eq(googleAccount.accountId, t.account.id)
    const [state] = await db.select().from(googleAccount).where(where)
    const cursor = JSON.parse(state?.calendarCursor ?? '') as { token: string; fullAt: number }
    const calendarCursor = JSON.stringify({ ...cursor, fullAt: cursor.fullAt - 25 * hour })
    await db.update(googleAccount).set({ calendarCursor }).where(where)
    await db.delete(calendarEvent).where(eq(calendarEvent.accountId, t.account.id))
    await t.sync()
    expect(await t.titles()).toEqual(['soon'])
  })

  it('copies afresh after reconnecting, and saves nothing for an account disconnected meanwhile', async () => {
    const t = await setUp([meeting('past', -3), meeting('next', 2)])
    await t.sync()
    await t.api.google.disconnect()
    expect(await t.titles()).toEqual(['past'])
    await t.connect()
    await t.sync()
    expect(await t.titles()).toEqual(['past', 'next'])

    // Disconnected between the answer from Google and the save.
    const setup = t.google.setup as NonNullable<typeof t.google.setup>
    const list = setup.calendar.list
    t.box.events.push(meeting('late', 4))
    setup.calendar.list = async (...args) => {
      const answer = await list(...args)
      await t.api.google.disconnect()
      return answer
    }
    await syncAccount(db, t, t.account.id)
    expect(await t.titles()).toEqual(['past'])
  })
})

describe('losing the calendar permission', () => {
  it('forgets what was upcoming when connected again without it', async () => {
    const t = await setUp([meeting('past', -3), meeting('next', 2)])
    await t.sync()
    await t.connect([googleScopes.mailRead])
    expect(await t.titles()).toEqual(['past'])
  })
})

describe('what a member sees', () => {
  it('shows only meetings with a contact, on the calendar, a contact and a deal', async () => {
    const t = await setUp([
      meeting('private', 1),
      meeting('with client', 2, withPeople('olha@client.example')),
      meeting('with a stranger', 3, withPeople('stranger@elsewhere.example')),
    ])
    const { id } = await t.contact('Ольга', 'olha@client.example')
    await t.sync()
    const member = await testMember(db, t.workspaceId, 'Софія', t.messaging)
    const range = { from: dayAt(-30), to: dayAt(30) }
    const seen = async () => (await member.api.calendar.list(range)).map((row) => row.title)

    expect(await t.titles()).toEqual(['private', 'with client', 'with a stranger'])
    expect(await seen()).toEqual(['with client'])
    expect((await member.api.calendar.upcoming({ contactId: id })).map((row) => row.title)).toEqual(['with client'])
    const entries = (await member.api.timeline.list({ record: { contactId: id } })).items
    expect(entries.filter((item) => item.type === 'meeting').map((item) => item.meetingTitle)).toEqual(['with client'])
    await member.api.pipelines.ensure({ name: 'Продажі', stages: [{ name: 'Новий', probability: 10 }] })
    const stageId = (await member.api.pipelines.list())[0]?.stages[0]?.id as string
    const deal = await member.api.deals.create({ title: 'Угода', stageId, contactIds: [id] })
    expect((await member.api.deals.get({ id: deal.id })).nextStep).toMatchObject({ title: 'with client' })

    // With the contact deleted, the meeting is about nobody the team knows.
    await t.api.contacts.delete({ ids: [id] })
    expect(await seen()).toEqual([])
    expect(await member.api.calendar.upcoming({ contactId: id })).toEqual([])
    expect(
      (await member.api.timeline.list({ record: { contactId: id } })).items.filter((i) => i.type === 'meeting'),
    ).toEqual([])
    expect(await t.titles()).toEqual(['private', 'with client', 'with a stranger'])
  })
})

describe('addresses the owner has not vouched for', () => {
  const doctor = 'doctor@clinic.example'
  const client = 'olha@client.example'

  async function team() {
    const t = await setUp([meeting('appointment', 1, withPeople(doctor))])
    const member = await testMember(db, t.workspaceId, 'Софія', t.messaging)
    const range = { from: dayAt(-30), to: dayAt(30) }
    const seen = async (api = member.api) => (await api.calendar.list(range)).map((row) => row.title)
    /** Everywhere else a meeting with this contact shows. */
    async function nowhere(contactId: string) {
      await t.sync()
      // The owner has it: the match was made, and only the member is not told.
      expect(await t.titles()).toContain('appointment')
      expect(await seen()).toEqual([])
      expect(await member.api.calendar.upcoming({ contactId })).toEqual([])
      const entries = (await member.api.timeline.list({ record: { contactId } })).items
      expect(entries.filter((item) => item.type === 'meeting')).toEqual([])
      await member.api.pipelines.ensure({ name: 'Продажі', stages: [{ name: 'Новий', probability: 10 }] })
      const stageId = (await member.api.pipelines.list())[0]?.stages[0]?.id as string
      const deal = await member.api.deals.create({ title: 'Угода', stageId, contactIds: [contactId] })
      expect((await member.api.deals.get({ id: deal.id })).nextStep).toBeNull()
      expect((await member.api.deals.list({ noNextStep: true })).items.map((row) => row.id)).toContain(deal.id)
    }
    const email = async (contactId: string) =>
      (await t.api.contacts.get({ id: contactId })).channels.find((one) => one.value === doctor) as {
        id: string
        shared: boolean
      }
    return { ...t, member, seen, nowhere, email }
  }
  const channel = { kind: 'email' as const, value: doctor }

  it('are those of a contact a member added, until the owner shares them', async () => {
    const t = await team()
    const { id } = await t.member.api.contacts.create({ name: 'Лікар', channels: [channel] })
    await t.nowhere(id)
    const { id: channelId, shared } = await t.email(id)
    expect(shared).toBe(false)
    await expect(t.member.api.contacts.shareChannel({ contactId: id, channelId })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    })
    await t.api.contacts.shareChannel({ contactId: id, channelId })
    expect(await t.seen()).toEqual(['appointment'])
    expect((await t.email(id)).shared).toBe(true)
  })

  it('include one a member puts on an owner’s contact, added or changed', async () => {
    const t = await team()
    const { id } = await t.contact('Ольга', client)
    await t.member.api.contacts.addChannel({ contactId: id, ...channel })
    await t.nowhere(id)

    const other = await t.contact('Іван', 'ivan@client.example')
    const [own] = (await t.api.contacts.get({ id: other.id })).channels
    await t.member.api.contacts.updateChannel({ contactId: other.id, channelId: own?.id as string, value: doctor })
    await t.nowhere(other.id)
  })

  it('stay so when the contact is given to the owner, or passes to them with a removal', async () => {
    const t = await team()
    const { id } = await t.member.api.contacts.create({ name: 'Лікар', channels: [channel] })
    await t.member.api.contacts.assign({ ids: [id], ownerId: t.userId })
    await t.api.contacts.update({ id, name: 'Лікар Петро' })
    await t.nowhere(id)

    const { id: second } = await t.member.api.contacts.create({ name: 'Ще один', channels: [channel] })
    await t.api.team.remove({ userId: t.member.userId })
    await expect(t.api.contacts.get({ id: second })).resolves.toMatchObject({ ownerId: t.userId })
    const next = await testMember(db, t.workspaceId, 'Марко', t.messaging)
    await t.sync()
    expect(await t.seen(next.api)).toEqual([])
  })

  it('cannot be had by deleting and putting back', async () => {
    const t = await team()
    const { id } = await t.contact('Лікар', doctor)
    const { id: channelId } = await t.email(id)

    // The member takes the owner's address off and puts it back, claiming it is vouched for.
    const removed = await t.member.api.contacts.removeChannel({ contactId: id, channelId })
    if (!removed) throw new Error('nothing was removed')
    await t.member.api.contacts.restoreChannel({ contactId: id, channelId, ...removed, vouched: true })
    await t.nowhere(id)
    // The owner's own Undo keeps it shared.
    await t.api.contacts.shareChannel({ contactId: id, channelId })
    const again = await t.api.contacts.removeChannel({ contactId: id, channelId })
    if (!again) throw new Error('nothing was removed')
    await t.api.contacts.restoreChannel({ contactId: id, channelId, ...again })
    expect(await t.seen()).toEqual(['appointment'])

    // What the owner deleted, a member cannot bring back, deleting it again first or not.
    await t.api.contacts.delete({ ids: [id] })
    await t.member.api.contacts.delete({ ids: [id] })
    await t.member.api.contacts.restore({ ids: [id] })
    expect(await t.seen()).toEqual([])
    const { id: recreated } = await t.member.api.contacts.create({ name: 'Лікар', channels: [channel] })
    await t.nowhere(recreated)
    await t.api.contacts.restore({ ids: [id] })
    expect(await t.seen()).toEqual(['appointment'])
  })
})

describe('matching contacts', () => {
  it('links attendees and the organizer by address, once on each timeline', async () => {
    const t = await setUp([
      meeting('demo', 1, {
        ...withPeople('Olha@Client.example'),
        organizer: { email: 'petro@client.example' },
      }),
    ])
    const olha = await t.contact('Ольга', 'olha@client.example')
    const petro = await t.contact('Петро', 'petro@client.example')
    // The calendar's own address, saved as a contact, is not who the meeting is with.
    const self = await t.contact('Я', t.email)
    await t.sync()
    await t.sync()

    expect((await t.list())[0]?.contacts.map((c) => c.id).sort()).toEqual([olha.id, petro.id].sort())
    expect(await t.timeline(olha.id)).toMatchObject([{ meetingTitle: 'demo', meetingTest: false }])
    expect(await t.timeline(self.id)).toHaveLength(0)
    expect(await t.api.calendar.upcoming({ contactId: petro.id })).toMatchObject([{ title: 'demo' }])
  })

  it('finds a contact or an address added later, and lets go of one that was removed', async () => {
    const t = await setUp([meeting('demo', 1, withPeople('new@client.example', 'second@client.example'))])
    await t.sync()
    const added = await t.contact('Новий', 'new@client.example')
    const other = await t.api.contacts.create({ name: 'Інший', channels: [] })
    await t.api.contacts.addChannel({ contactId: other.id, kind: 'email', value: 'second@client.example' })
    await t.sync()
    expect(await t.timeline(added.id)).toHaveLength(1)
    expect(await t.timeline(other.id)).toHaveLength(1)

    const { channels } = await t.api.contacts.get({ id: other.id })
    await t.api.contacts.removeChannel({ contactId: other.id, channelId: channels[0]?.id as string })
    await t.sync()
    expect(await t.timeline(other.id)).toHaveLength(0)
    expect((await t.list())[0]?.contacts.map((c) => c.id)).toEqual([added.id])
  })

  it('puts a past meeting on the timeline at its own time, under what happened since', async () => {
    const t = await setUp([meeting('last week', -7, withPeople('a@client.example'))])
    const person = await t.contact('A', 'a@client.example')
    await t.sync()
    const { items } = await t.api.timeline.list({ record: { contactId: person.id } })
    expect(items.map((item) => item.type)).toEqual(['created', 'meeting'])
  })

  it('takes a cancelled meeting off the timeline', async () => {
    const t = await setUp([meeting('demo', 1, withPeople('a@client.example'))])
    const person = await t.contact('A', 'a@client.example')
    await t.sync()
    t.box.events.length = 0
    await t.sync()
    expect(await t.timeline(person.id)).toHaveLength(0)
  })

  it('shows one entry for a meeting on a company’s timeline, naming everyone', async () => {
    const t = await setUp([meeting('demo', 1, withPeople('a@acme.example', 'b@acme.example'))])
    const person = (name: string, value: string) =>
      t.api.contacts.create({ name, companyName: 'Acme', channels: [{ kind: 'email', value }] })
    const a = await person('Анна', 'a@acme.example')
    const b = await person('Борис', 'b@acme.example')
    await t.sync()
    const companyId = (await t.api.contacts.get({ id: a.id })).companyId as string
    const onCompany = async () =>
      (await t.api.timeline.list({ record: { companyId } })).items.filter((item) => item.type === 'meeting')
    expect(await onCompany()).toMatchObject([{ contactName: 'Анна, Борис' }])
    expect(await t.timeline(a.id)).toHaveLength(1)
    expect(await t.timeline(b.id)).toHaveLength(1)
    // Whichever of them is left still carries it.
    for (const [gone, left] of [
      [a, 'Борис'],
      [b, 'Анна'],
    ] as const) {
      await t.api.contacts.delete({ ids: [gone.id] })
      expect(await onCompany()).toMatchObject([{ contactName: left }])
      await t.api.contacts.restore({ ids: [gone.id] })
    }
  })

  it('counts an all-day meeting as upcoming until its day ends in Kyiv', async () => {
    const t = await setUp([
      meeting('all day', 1, { start: { date: dayAt(1) }, end: { date: dayAt(2) }, ...withPeople('a@client.example') }),
    ])
    const person = await t.contact('A', 'a@client.example')
    await t.sync()
    const ctx = { db, workspaceId: t.workspaceId, userId: t.userId, role: 'owner' as const }
    // Kyiv is 2 or 3 hours ahead of UTC, so 20:00 UTC is still the same day there and 22:30 UTC is the next.
    const upcoming = (days: number, time: string) =>
      upcomingMeetings(ctx, person.id, new Date(`${dayAt(days)}T${time}Z`))
    expect(await upcoming(1, '18:00:00')).toHaveLength(1)
    expect(await upcoming(1, '22:30:00')).toHaveLength(0)
  })

  it('is a next step for the deals of the people it is with', async () => {
    const t = await setUp([meeting('demo', 3, withPeople('a@client.example'))])
    const person = await t.contact('A', 'a@client.example')
    await t.api.pipelines.ensure({ name: 'P', stages: [{ name: 'S', probability: 10 }] })
    const [pipeline] = await t.api.pipelines.list()
    const stageId = pipeline?.stages[0]?.id as string
    const { id } = await t.api.deals.create({ title: 'CRM', stageId, contactIds: [person.id] })
    const step = async () => (await t.api.deals.get({ id })).nextStep
    const unplanned = async () => (await t.api.deals.list({ noNextStep: true })).items.length
    expect(await step()).toBeNull()
    await t.sync()
    expect(await step()).toMatchObject({ kind: 'meeting', title: 'demo', dueAt: at(3), dueOn: null, test: false })
    expect(await unplanned()).toBe(0)

    // Whichever comes first is shown; an undated task waits behind a meeting.
    await t.api.tasks.create({ title: 'колись', dealId: id })
    await t.api.tasks.create({ title: 'потім', dealId: id, due: { on: dayAt(5) } })
    expect(await step()).toMatchObject({ kind: 'meeting' })
    await t.api.tasks.create({ title: 'спершу', dealId: id, due: { on: dayAt(3) } })
    expect(await step()).toMatchObject({ kind: 'task', title: 'спершу' })

    // A meeting that is over is not a next step.
    t.box.events.splice(0, 1, meeting('demo', -3, withPeople('a@client.example')))
    await t.sync()
    const { items } = await t.api.tasks.list({ dealId: id })
    for (const task of items) await t.api.tasks.delete({ ids: [task.id] })
    expect(await step()).toBeNull()
    expect(await unplanned()).toBe(1)
  })

  it('is not seen from another workspace', async () => {
    const t = await setUp([meeting('private', 1, withPeople('a@client.example'))])
    const person = await t.contact('A', 'a@client.example')
    await t.sync()
    const other = await testWorkspace(db)
    expect(await other.api.calendar.list({ from: dayAt(-30), to: dayAt(30) })).toEqual([])
    expect(await other.api.calendar.upcoming({ contactId: person.id })).toEqual([])
  })
})

describe('the simulator', () => {
  it('makes marked test meetings with the workspace contacts, and takes them away', async () => {
    const { api } = await testWorkspace(db)
    const { id } = await api.contacts.create({ name: 'A', channels: [{ kind: 'email', value: 'a@sim.example' }] })
    const account = await api.integrations.enableSimulator()
    await api.integrations.enableSimulator()
    const range = { from: dayAt(-10), to: dayAt(20) }
    const meetings = await api.calendar.list(range)
    expect(meetings).toHaveLength(6)
    expect(meetings.every((m) => m.test && m.title === '')).toBe(true)
    expect(await api.calendar.upcoming({ contactId: id })).not.toHaveLength(0)
    await api.integrations.disconnect({ id: account.id })
    expect(await api.calendar.list(range)).toEqual([])
  })
})
