import { afterAll, describe, expect, it } from 'vitest'
import { createDb } from '../../platform/db.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { testWorkspace } from '../../test/workspace.ts'

const db = createDb(testDatabaseUrl())
afterAll(() => db.$client.end())

const titles = (page: { items: { title: string }[] }) => page.items.map((t) => t.title)

describe('tasks', () => {
  it('orders by day then time, undated last, and pages without gaps', async () => {
    const { api } = await testWorkspace(db)
    await api.tasks.create({ title: 'колись' })
    await api.tasks.create({ title: 'о 15', due: { on: '2027-01-02', at: '2027-01-02T13:00:00.000Z' } })
    await api.tasks.create({ title: 'весь день', due: { on: '2027-01-02' } })
    await api.tasks.create({ title: 'раніше', due: { on: '2027-01-01' } })
    await api.tasks.create({ title: 'колись теж' })

    const seen: string[] = []
    let cursor: string | null | undefined
    do {
      const page = await api.tasks.list({ limit: 2, cursor })
      seen.push(...titles(page))
      cursor = page.nextCursor
    } while (cursor)
    expect(seen).toEqual(['раніше', 'весь день', 'о 15', 'колись', 'колись теж'])
    expect(titles(await api.tasks.list({ from: '2027-01-02', to: '2027-01-31' }))).toEqual(['весь день', 'о 15'])
    expect(titles(await api.tasks.list({ to: '2027-01-01' }))).toEqual(['раніше'])
  })

  it('lists finished tasks latest first, and pages without gaps', async () => {
    const { api } = await testWorkspace(db)
    for (const title of ['перше', 'друге', 'третє']) {
      const { id } = await api.tasks.create({ title })
      await api.tasks.setDone({ id, done: true })
    }
    const first = await api.tasks.list({ state: 'done', limit: 2 })
    const rest = await api.tasks.list({ state: 'done', limit: 2, cursor: first.nextCursor })
    expect([...titles(first), ...titles(rest)]).toEqual(['третє', 'друге', 'перше'])
    expect(rest.nextCursor).toBeNull()
  })

  it('assigns to the current user unless told otherwise, and changes or removes the date', async () => {
    const { api, userId } = await testWorkspace(db)
    const { id } = await api.tasks.create({ title: 'Дзвінок', due: { on: '2027-01-02' } })
    expect(await api.tasks.get({ id })).toMatchObject({ assigneeId: userId, dueOn: '2027-01-02', dueAt: null })
    await api.tasks.update({ id, title: 'Зустріч' })
    expect(await api.tasks.get({ id })).toMatchObject({ title: 'Зустріч', dueOn: '2027-01-02' })
    await api.tasks.update({ id, due: null, assigneeId: null })
    expect(await api.tasks.get({ id })).toMatchObject({ dueOn: null, assigneeId: null })
  })

  it('puts a finished task on the timelines of its deal and contact, and takes it off when reopened', async () => {
    const { api } = await testWorkspace(db)
    await api.pipelines.ensure({ name: 'Воронка', stages: [{ name: 'Нові', probability: 10 }] })
    const stageId = (await api.pipelines.list())[0]?.stages[0]?.id as string
    const contact = await api.contacts.create({ name: 'Олена', companyName: 'Явір' })
    const deal = await api.deals.create({ title: 'Сайт', stageId, contactIds: [contact.id] })
    const { id } = await api.tasks.create({ title: 'Надіслати', dealId: deal.id })
    expect(await api.tasks.get({ id })).toMatchObject({ dealTitle: 'Сайт', companyName: 'Явір' })

    const done = async () =>
      (await api.timeline.list({ record: { contactId: contact.id } })).items.filter((a) => a.type === 'task_done')
    await api.tasks.setDone({ id, done: true })
    await api.tasks.setDone({ id, done: true })
    expect(await done()).toHaveLength(1)
    expect(titles(await api.tasks.list({}))).toEqual([])
    expect(titles(await api.tasks.list({ state: 'done' }))).toEqual(['Надіслати'])
    await api.tasks.setDone({ id, done: false })
    expect(await done()).toHaveLength(0)

    // A company's tasks include its deals' tasks.
    const companyId = (await api.contacts.get({ id: contact.id })).companyId as string
    expect(titles(await api.tasks.list({ companyId }))).toEqual(['Надіслати'])
    // Tasks of a deleted deal are out of sight until it is restored.
    await api.deals.delete({ ids: [deal.id] })
    expect(titles(await api.tasks.list({}))).toEqual([])
    await api.deals.restore({ ids: [deal.id] })
    expect(titles(await api.tasks.list({}))).toEqual(['Надіслати'])
  })

  it('tells the company a task names apart from the one its deal brings', async () => {
    const { api } = await testWorkspace(db)
    await api.pipelines.ensure({ name: 'Воронка', stages: [{ name: 'Нові', probability: 10 }] })
    const stageId = (await api.pipelines.list())[0]?.stages[0]?.id as string
    const deal = await api.deals.create({ title: 'Сайт', stageId, companyName: 'Явір' })
    const own = await api.companies.create({ name: 'Зерно' })

    const { id } = await api.tasks.create({ title: 'Дзвінок', dealId: deal.id })
    expect(await api.tasks.get({ id })).toMatchObject({ companyName: 'Явір', ownCompanyId: null })
    await api.tasks.update({ id, companyId: own.id })
    expect(await api.tasks.get({ id })).toMatchObject({ companyName: 'Зерно', ownCompanyId: own.id })
    // Picking the deal's own company is still the task's choice, and stays when the deal is removed.
    await api.tasks.update({ id, dealId: null })
    expect(await api.tasks.get({ id })).toMatchObject({ companyName: 'Зерно', ownCompanyId: own.id })
  })

  it('does not let one workspace see or link what belongs to another', async () => {
    const ours = await testWorkspace(db)
    const theirs = await testWorkspace(db)
    const contact = await ours.api.contacts.create({ name: 'Олена' })
    const { id } = await ours.api.tasks.create({ title: 'Наше' })

    await expect(theirs.api.tasks.get({ id })).rejects.toThrow('NOT_FOUND')
    await expect(theirs.api.tasks.setDone({ id, done: true })).rejects.toThrow('NOT_FOUND')
    await expect(theirs.api.tasks.update({ id, title: 'x' })).rejects.toThrow('NOT_FOUND')
    await expect(theirs.api.tasks.create({ title: 'x', contactId: contact.id })).rejects.toThrow('NOT_FOUND')
    await expect(theirs.api.tasks.create({ title: 'x', assigneeId: ours.userId })).rejects.toThrow('UNKNOWN_OWNER')
    await theirs.api.tasks.delete({ ids: [id] })
    expect(titles(await ours.api.tasks.list({}))).toEqual(['Наше'])
  })
})
