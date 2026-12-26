import type { RuleDefinition } from '@nytka/shared'
import { sql } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { loadConfig } from '../../platform/config.ts'
import { createDb } from '../../platform/db.ts'
import type { DomainEvent } from '../../platform/jobs.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { testMember, testWorkspace } from '../../test/workspace.ts'
import { createMessaging } from '../messaging/index.ts'
import { runEvent, runScheduled } from './engine.ts'

const db = createDb(testDatabaseUrl())
afterAll(() => db.$client.end())

async function setup() {
  const events: DomainEvent[] = []
  const messaging = createMessaging(loadConfig({}), {
    emit: async (_tx, event) => {
      events.push(event)
    },
  })
  const workspace = await testWorkspace(db, 'Олексій', messaging)
  await workspace.api.pipelines.ensure({
    name: 'Продажі',
    stages: [
      { name: 'Нові', probability: 10 },
      { name: 'Пропозиція', probability: 60 },
    ],
  })
  const [pipeline] = await workspace.api.pipelines.list()
  const [first, second] = pipeline?.stages ?? []
  if (!first || !second) throw new Error('no stages')
  const rule = (name: string, definition: RuleDefinition) => workspace.api.automation.create({ name, definition })
  /** Makes a deal and everything about it look untouched for this long. */
  const neglect = async (days: number) => {
    const back = sql`now() - make_interval(days => ${days}::int)`
    await db.execute(sql`update deal set last_activity_at = ${back} where workspace_id = ${workspace.workspaceId}`)
    await db.execute(sql`update contact set last_activity_at = ${back} where workspace_id = ${workspace.workspaceId}`)
  }
  return { ...workspace, messaging, events, first, second, rule, neglect }
}

const task = { type: 'create_task', title: 'Зв’язатися з клієнтом', assignee: 'owner', dueInDays: 0 } as const
const idle: RuleDefinition = { trigger: 'deal_idle', days: 7, conditions: {}, actions: [task] }

describe('an idle deal', () => {
  it('creates exactly one task, however often it is checked', async () => {
    const { api, rule, neglect, first } = await setup()
    const { id: dealId } = await api.deals.create({ title: 'CRM для стоматології', stageId: first.id })
    await rule('Угода без руху', idle)

    await runScheduled(db)
    expect((await api.tasks.list({ dealId })).items).toHaveLength(0)

    await neglect(8)
    await Promise.all([runScheduled(db), runScheduled(db)])
    await runScheduled(db)

    expect((await api.tasks.list({ dealId })).items).toMatchObject([{ title: task.title }])
    expect(await api.automation.runs({})).toMatchObject([{ status: 'success', subject: 'CRM для стоматології' }])
  })

  it('starts over after new activity', async () => {
    const { api, rule, neglect, first } = await setup()
    const { id: dealId } = await api.deals.create({ title: 'Угода', stageId: first.id })
    await rule('Угода без руху', idle)
    await neglect(9)
    await runScheduled(db)
    await api.deals.addNote({ dealId, body: 'Подзвонив' })
    await runScheduled(db)
    expect((await api.tasks.list({ dealId })).items).toHaveLength(1)
    await neglect(8)
    await runScheduled(db)
    expect((await api.tasks.list({ dealId })).items).toHaveLength(2)
  })

  it('is left alone when the conditions do not hold, or a contact wrote lately', async () => {
    const { api, rule, neglect, first, second } = await setup()
    const small = await api.deals.create({ title: 'Мала', stageId: second.id, amount: 100 })
    const early = await api.deals.create({ title: 'Рання', stageId: first.id, amount: 5_000_000 })
    const { id: contactId } = await api.contacts.create({ name: 'Ірина', channels: [] })
    const active = await api.deals.create({
      title: 'Жива',
      stageId: second.id,
      amount: 5_000_000,
      contactIds: [contactId],
    })
    await rule('Угода без руху', {
      ...idle,
      conditions: { stageIds: [second.id], minAmount: { amount: 2_000_000, currency: 'UAH' } },
    })
    await neglect(10)
    await db.execute(sql`update contact set last_activity_at = now() where id = ${contactId}`)
    await runScheduled(db)
    for (const { id } of [small, early, active]) expect((await api.tasks.list({ dealId: id })).items).toHaveLength(0)
  })

  it('logs a failure when the deal has nobody responsible', async () => {
    const { api, rule, neglect, first } = await setup()
    const { id } = await api.deals.create({ title: 'Нічия', stageId: first.id })
    await api.deals.update({ id, ownerId: null })
    await rule('Угода без руху', idle)
    await neglect(8)
    await runScheduled(db)
    await runScheduled(db)
    expect(await api.automation.runs({})).toMatchObject([{ status: 'failed', reason: 'no_owner' }])
    expect((await api.tasks.list({ dealId: id })).items).toHaveLength(0)
  })

  it('does not fire for a rule that is switched off or deleted', async () => {
    const { api, rule, neglect, first } = await setup()
    const { id: dealId } = await api.deals.create({ title: 'Угода', stageId: first.id })
    const { id } = await rule('Угода без руху', idle)
    await api.automation.setEnabled({ id, enabled: false })
    await neglect(8)
    await runScheduled(db)
    await api.automation.setEnabled({ id, enabled: true })
    await api.automation.delete({ id })
    await runScheduled(db)
    expect((await api.tasks.list({ dealId })).items).toHaveLength(0)
  })

  it('is tried again once what made it fail is put right', async () => {
    const { api, rule, neglect, first, userId } = await setup()
    const { id } = await api.deals.create({ title: 'Нічия', stageId: first.id })
    await api.deals.update({ id, ownerId: null })
    await rule('Угода без руху', idle)
    await neglect(8)
    await runScheduled(db)
    await api.deals.update({ id, ownerId: userId })
    await runScheduled(db)
    await runScheduled(db)
    expect((await api.tasks.list({ dealId: id })).items).toHaveLength(1)
    expect(await api.automation.runs({})).toMatchObject([{ status: 'success', reason: null }])
  })
})

describe('a won deal', () => {
  const won: RuleDefinition = {
    trigger: 'deal_won',
    conditions: { minAmount: { amount: 1000, currency: 'UAH' } },
    actions: [{ ...task, title: 'Онбординг', dueInDays: 2 }],
  }

  it('gets its task once, even when the job is delivered twice', async () => {
    const { api, rule, events, messaging, first } = await setup()
    const { id } = await api.deals.create({ title: 'Угода', stageId: first.id, amount: 5000 })
    await rule('Угоду виграно', won)
    await api.deals.setStatus({ id, status: 'won' })
    const [event] = events
    if (!event) throw new Error('nothing emitted')
    await runEvent(db, messaging, event)
    await runEvent(db, messaging, event)
    expect((await api.tasks.list({ dealId: id })).items).toMatchObject([{ title: 'Онбординг' }])
    expect(await api.automation.runs({})).toHaveLength(1)
  })

  it('still gets its task when the reopening is undone', async () => {
    const { api, rule, events, messaging, first } = await setup()
    const { id } = await api.deals.create({ title: 'Угода', stageId: first.id, amount: 5000 })
    await rule('Угоду виграно', won)
    await api.deals.setStatus({ id, status: 'won' })
    await api.deals.setStatus({ id, status: 'open' })
    for (const event of events.splice(0)) await runEvent(db, messaging, event)
    await api.deals.setStatus({ id, status: 'won', restore: true })
    for (const event of events) await runEvent(db, messaging, event)
    expect((await api.tasks.list({ dealId: id })).items).toHaveLength(1)
  })

  it('does nothing when the win was taken back, and says why when it is too small', async () => {
    const { api, rule, events, messaging, first } = await setup()
    const back = await api.deals.create({ title: 'Скасована', stageId: first.id, amount: 5000 })
    const small = await api.deals.create({ title: 'Візитка', stageId: first.id, amount: 1 })
    await rule('Угоду виграно', won)
    await api.deals.setStatus({ id: back.id, status: 'won' })
    await api.deals.setStatus({ id: back.id, status: 'open' })
    await api.deals.setStatus({ id: small.id, status: 'won' })
    for (const event of events) await runEvent(db, messaging, event)
    expect(await api.automation.runs({})).toMatchObject([
      { status: 'skipped', reason: 'amount_below', subject: 'Візитка' },
    ])
  })
})

describe('a new Telegram lead', () => {
  const lead = async () => {
    const workspace = await setup()
    await workspace.rule('Новий лід', {
      trigger: 'telegram_lead',
      actions: [
        { ...task, title: 'Відповісти' },
        { type: 'create_deal', stageId: workspace.first.id },
        { type: 'create_contact' },
      ],
    })
    await workspace.api.integrations.enableSimulator()
    await workspace.api.conversations.simulate({ sender: { name: 'Марко', username: 'marko' }, text: 'Добрий день' })
    return workspace
  }

  it('becomes a contact with a deal and a task', async () => {
    const { api, events, messaging } = await lead()
    expect(events).toMatchObject([{ type: 'lead.new' }])
    for (const event of [...events, ...events]) await runEvent(db, messaging, event)

    const { items: contacts } = await api.contacts.list({})
    expect(contacts).toMatchObject([{ name: 'Марко' }])
    const contactId = contacts[0]?.id ?? ''
    const { items: deals } = await api.deals.list({ contactId })
    expect(deals).toMatchObject([{ title: 'Марко', nextStep: { title: 'Відповісти' } }])
    expect((await api.tasks.list({ contactId })).items).toHaveLength(1)
    const [chat] = (await api.conversations.list({})).items
    expect(chat?.contactId).toBe(contactId)
    // Nobody did it, and the timeline says which rule did.
    const { items } = await api.timeline.list({ record: { contactId }, limit: 20 })
    expect(items.find((i) => i.type === 'deal_created')).toMatchObject({
      actorName: null,
      data: { automation: 'Новий лід' },
    })
  })

  it('is not made twice when someone made the contact first', async () => {
    const { api, events, messaging } = await lead()
    const [chat] = (await api.conversations.list({})).items
    await api.conversations.createContact({ conversationId: chat?.id ?? '', name: 'Марко' })
    for (const event of events) await runEvent(db, messaging, event)
    expect((await api.contacts.list({})).items).toHaveLength(1)
    expect(await api.automation.runs({})).toMatchObject([{ status: 'skipped', reason: 'already_linked' }])
  })
})

describe('somebody already known', () => {
  it('is no new lead, even when two contacts share the handle', async () => {
    const { api, events } = await setup()
    for (const name of ['Марко', 'Марко М.']) {
      await api.contacts.create({ name, channels: [{ kind: 'telegram', value: '@marko' }] })
    }
    await api.integrations.enableSimulator()
    await api.conversations.simulate({ sender: { name: 'Марко', username: 'marko' }, text: 'Добрий день' })
    expect(events).toHaveLength(0)
  })
})

describe('access', () => {
  it('lets a member see the rules but not change them, and keeps workspaces apart', async () => {
    const owner = await setup()
    const { id } = await owner.rule('Угода без руху', idle)
    const member = await testMember(db, owner.workspaceId)
    expect(await member.api.automation.list()).toHaveLength(1)
    await expect(member.api.automation.setEnabled({ id, enabled: false })).rejects.toMatchObject({ code: 'FORBIDDEN' })
    await expect(member.api.automation.create({ name: 'Моє', definition: idle })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    })

    const other = await setup()
    expect(await other.api.automation.list()).toHaveLength(0)
    await expect(other.api.automation.delete({ id })).rejects.toMatchObject({ code: 'NOT_FOUND' })
    await expect(
      other.rule('Чужий', { ...idle, actions: [{ ...task, assignee: member.userId }] }),
    ).rejects.toMatchObject({ message: 'UNKNOWN_OWNER' })
  })
})
