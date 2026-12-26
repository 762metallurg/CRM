import { sql } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { createDb } from '../../platform/db.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { testWorkspace } from '../../test/workspace.ts'

const db = createDb(testDatabaseUrl())
afterAll(() => db.$client.end())

const pipelineInput = {
  name: 'Основна воронка',
  stages: [
    { name: 'Нові', probability: 10 },
    { name: 'Пропозиція', probability: 50 },
  ],
}

async function workspaceWithPipeline() {
  const workspace = await testWorkspace(db)
  await workspace.api.pipelines.ensure(pipelineInput)
  const [pipeline] = await workspace.api.pipelines.list()
  const [first, second] = pipeline?.stages ?? []
  if (!pipeline || !first || !second) throw new Error('pipeline missing')
  return { ...workspace, pipeline, first, second }
}

describe('pipelines', () => {
  it('creates the first pipeline once, however many ask', async () => {
    const { api } = await testWorkspace(db)
    await Promise.all([1, 2, 3].map(() => api.pipelines.ensure(pipelineInput)))
    const pipelines = await api.pipelines.list()
    expect(pipelines).toHaveLength(1)
    expect(pipelines[0]?.stages.map((s) => [s.name, s.probability, s.dealCount])).toEqual([
      ['Нові', 10, 0],
      ['Пропозиція', 50, 0],
    ])
  })

  it('adds, renames and reorders stages, and refuses an order that no longer fits', async () => {
    const { api, pipeline, first, second } = await workspaceWithPipeline()
    const { id } = await api.pipelines.addStage({ pipelineId: pipeline.id, name: 'Перемовини', probability: 70 })
    await api.pipelines.updateStage({ id: first.id, name: 'Ліди' })
    await api.pipelines.reorderStages({ pipelineId: pipeline.id, stageIds: [id, first.id, second.id] })
    expect((await api.pipelines.list())[0]?.stages.map((s) => s.name)).toEqual(['Перемовини', 'Ліди', 'Пропозиція'])
    await expect(
      api.pipelines.reorderStages({ pipelineId: pipeline.id, stageIds: [first.id, second.id] }),
    ).rejects.toThrow('STAGES_CHANGED')
  })

  it('deletes a stage with deals only when told where they go', async () => {
    const { api, first, second } = await workspaceWithPipeline()
    const contact = await api.contacts.create({ name: 'Олена' })
    const { id } = await api.deals.create({ title: 'CRM', stageId: first.id, contactIds: [contact.id] })
    const gone = await api.deals.create({ title: 'Видалена', stageId: first.id })
    await api.deals.delete({ ids: [gone.id] })
    await expect(api.pipelines.deleteStage({ id: first.id })).rejects.toThrow('STAGE_HAS_DEALS')
    await expect(api.pipelines.deleteStage({ id: first.id, moveToStageId: first.id })).rejects.toThrow('UNKNOWN_STAGE')
    await api.pipelines.deleteStage({ id: first.id, moveToStageId: second.id })
    expect((await api.deals.get({ id })).stageId).toBe(second.id)
    // The move is on the timeline of the deal and of its contact; a deleted deal gets no entry.
    for (const record of [{ dealId: id }, { contactId: contact.id }]) {
      const entry = (await api.timeline.list({ record })).items.find((i) => i.type === 'stage_changed')
      expect(entry?.data).toEqual({ from: 'Нові', to: 'Пропозиція' })
    }
    const moves = await db.execute<{ id: string }>(
      sql`select id from activity where deal_id = ${gone.id} and type = 'stage_changed'`,
    )
    expect(moves.rows).toHaveLength(0)
    expect((await api.pipelines.list())[0]?.stages).toHaveLength(1)
    await expect(api.pipelines.deleteStage({ id: second.id })).rejects.toThrow('LAST_STAGE')
  })

  it('moves a deleted deal out of a removed stage, so that restoring it works', async () => {
    const { api, first, second } = await workspaceWithPipeline()
    const { id } = await api.deals.create({ title: 'CRM', stageId: first.id })
    await api.deals.delete({ ids: [id] })
    await api.pipelines.deleteStage({ id: first.id })
    await api.deals.restore({ ids: [id] })
    expect((await api.deals.get({ id })).stageId).toBe(second.id)
  })

  it('keeps the last pipeline and any with deals', async () => {
    const { api, pipeline } = await workspaceWithPipeline()
    await expect(api.pipelines.delete({ id: pipeline.id })).rejects.toThrow('LAST_PIPELINE')
    const other = await api.pipelines.create({ name: 'Партнери', stages: pipelineInput.stages })
    const [, added] = await api.pipelines.list()
    const { id } = await api.deals.create({ title: 'CRM', stageId: added?.stages[0]?.id as string })
    await expect(api.pipelines.delete({ id: other.id })).rejects.toThrow('PIPELINE_HAS_DEALS')
    await api.deals.delete({ ids: [id] })
    await api.pipelines.delete({ id: other.id })
    expect(await api.pipelines.list()).toHaveLength(1)
    await api.pipelines.restore({ id: other.id })
    expect(await api.pipelines.list()).toHaveLength(2)

    // Restoring a deal brings back the pipeline that was deleted after it.
    await api.pipelines.delete({ id: other.id })
    await api.deals.restore({ ids: [id] })
    expect(await api.pipelines.list()).toHaveLength(2)
  })

  it('never leaves a new deal in a pipeline being deleted', async () => {
    const { api } = await workspaceWithPipeline()
    for (let round = 0; round < 5; round++) {
      const { id } = await api.pipelines.create({ name: 'Тимчасова', stages: pipelineInput.stages })
      const stageId = (await api.pipelines.list()).find((p) => p.id === id)?.stages[0]?.id as string
      const [created, deleted] = await Promise.allSettled([
        api.deals.create({ title: 'CRM', stageId }),
        api.pipelines.delete({ id }),
      ])
      expect([created.status, deleted.status].sort()).toEqual(['fulfilled', 'rejected'])
    }
  })
})

describe('deals', () => {
  it('takes the company of its contact and reuses a typed company', async () => {
    const { api, first } = await workspaceWithPipeline()
    const contact = await api.contacts.create({ name: 'Олена Коваль', companyName: 'Явір' })
    const { id } = await api.deals.create({ title: 'Сайт', stageId: first.id, contactIds: [contact.id] })
    expect(await api.deals.get({ id })).toMatchObject({
      companyName: 'Явір',
      contacts: [{ id: contact.id, name: 'Олена Коваль' }],
      ownerName: 'Олексій',
      status: 'open',
      stageName: 'Нові',
      nextStep: null,
    })
    await api.deals.create({ title: 'Бот', stageId: first.id, companyName: 'явір' })
    expect((await api.companies.list({})).items).toHaveLength(1)
  })

  it('moves and closes a deal, keeping history and the timeline', async () => {
    const { api, first, second } = await workspaceWithPipeline()
    const contact = await api.contacts.create({ name: 'Олена' })
    const { id } = await api.deals.create({ title: 'Сайт', stageId: first.id, contactIds: [contact.id] })
    await api.deals.move({ id, stageId: second.id })
    await api.deals.move({ id, stageId: second.id })
    await api.deals.setStatus({ id, status: 'lost', lostReason: 'Дорого' })
    expect(await api.deals.get({ id })).toMatchObject({ status: 'lost', lostReason: 'Дорого' })
    await api.deals.setStatus({ id, status: 'open' })
    await api.deals.setStatus({ id, status: 'won' })
    expect(await api.deals.get({ id })).toMatchObject({ status: 'won', lostReason: null })

    const history = await db.execute<{ status: string }>(
      sql`select status from deal_stage_history where deal_id = ${id} order by id`,
    )
    expect(history.rows.map((r) => r.status)).toEqual(['open', 'open', 'lost', 'open', 'won'])

    const timeline = await api.timeline.list({ record: { dealId: id } })
    expect(timeline.items.map((a) => a.type)).toEqual([
      'deal_won',
      'deal_reopened',
      'deal_lost',
      'stage_changed',
      'deal_created',
    ])
    expect(timeline.items[3]?.data).toEqual({ from: 'Нові', to: 'Пропозиція' })
    // The contact's history shows the deal too, until the deal is deleted.
    const about = async () => (await api.timeline.list({ record: { contactId: contact.id } })).items
    expect((await about()).filter((a) => a.dealTitle === 'Сайт')).toHaveLength(5)
    await api.deals.delete({ ids: [id] })
    expect((await about()).map((a) => a.type)).toEqual(['created'])
  })

  it('shows open deals on the board with counts and totals by currency', async () => {
    const { api, pipeline, first, second } = await workspaceWithPipeline()
    await api.deals.create({ title: 'А', stageId: first.id, amount: 100_00 })
    await api.deals.create({ title: 'Б', stageId: first.id, amount: 200_00 })
    await api.deals.create({ title: 'В', stageId: first.id, amount: 5_00, currency: 'USD' })
    const won = await api.deals.create({ title: 'Г', stageId: second.id, amount: 1 })
    await api.deals.setStatus({ id: won.id, status: 'won' })

    const board = await api.deals.board({ pipelineId: pipeline.id })
    expect(board.stages[0]).toMatchObject({
      count: 3,
      totals: [
        { currency: 'UAH', amount: 300_00 },
        { currency: 'USD', amount: 5_00 },
      ],
    })
    expect(board.stages[0]?.items.map((d) => d.title)).toEqual(['В', 'Б', 'А'])
    expect(board.stages[1]).toMatchObject({ count: 0, totals: [], items: [] })
  })

  it('pages through every sort without gaps or repeats', async () => {
    const { api, first } = await workspaceWithPipeline()
    const days = ['2027-01-05', null, '2027-01-01', '2027-01-05', null]
    for (const [i, day] of days.entries())
      await api.deals.create({ title: `Угода ${i % 3}`, stageId: first.id, amount: i % 2, expectedCloseOn: day })
    for (const sort of ['created', 'title', 'amount', 'close'] as const) {
      const seen: string[] = []
      let cursor: string | null | undefined
      do {
        const page = await api.deals.list({ sort, limit: 2, cursor })
        seen.push(...page.items.map((d) => d.id))
        cursor = page.nextCursor
      } while (cursor)
      expect(new Set(seen).size, sort).toBe(5)
      expect(seen, sort).toHaveLength(5)
    }
  })

  it('flags an open deal without an open task, and shows the soonest one', async () => {
    const { api, first } = await workspaceWithPipeline()
    const { id } = await api.deals.create({ title: 'Сайт', stageId: first.id })
    await api.deals.create({ title: 'Бот', stageId: first.id })
    await api.tasks.create({ title: 'Пізніше', dealId: id, due: { on: '2027-02-01' } })
    const soon = await api.tasks.create({
      title: 'Дзвінок',
      dealId: id,
      due: { on: '2027-01-02', at: '2027-01-02T09:00:00.000Z' },
    })
    expect((await api.deals.get({ id })).nextStep).toEqual({
      kind: 'task',
      test: false,
      id: soon.id,
      title: 'Дзвінок',
      dueOn: '2027-01-02',
      dueAt: '2027-01-02T09:00:00.000Z',
    })
    expect((await api.deals.list({ noNextStep: true })).items.map((d) => d.title)).toEqual(['Бот'])

    // A task about a deleted contact is out of sight, so it is not a next step.
    const contact = await api.contacts.create({ name: 'Олена' })
    for (const task of (await api.tasks.list({ dealId: id })).items)
      await api.tasks.update({ id: task.id, contactId: contact.id })
    await api.contacts.delete({ ids: [contact.id] })
    expect((await api.deals.get({ id })).nextStep).toBeNull()
    expect((await api.deals.list({ noNextStep: true })).items).toHaveLength(2)
  })

  it('keeps a company the user cleared off a new deal', async () => {
    const { api, first } = await workspaceWithPipeline()
    const contact = await api.contacts.create({ name: 'Олена', companyName: 'Явір' })
    const base = { title: 'Сайт', stageId: first.id, contactIds: [contact.id] }
    const taken = await api.deals.create(base)
    const cleared = await api.deals.create({ ...base, companyId: null })
    expect((await api.deals.get(taken)).companyName).toBe('Явір')
    expect((await api.deals.get(cleared)).companyName).toBeNull()
  })

  it('refuses a close date with a slip in the year', async () => {
    const { api, first } = await workspaceWithPipeline()
    const base = { title: 'Сайт', stageId: first.id }
    await expect(api.deals.create({ ...base, expectedCloseOn: '0026-05-01' })).rejects.toThrow('DAY_OUT_OF_RANGE')
    const { id } = await api.deals.create(base)
    await expect(api.deals.update({ id, expectedCloseOn: '2101-01-01' })).rejects.toThrow('DAY_OUT_OF_RANGE')
    await expect(api.tasks.create({ title: 'x', due: { on: '0026-05-01' } })).rejects.toThrow('DAY_OUT_OF_RANGE')
  })

  it('gives a deal its first close date back on Undo, and a new one when closed again', async () => {
    const { api, first, second } = await workspaceWithPipeline()
    const { id } = await api.deals.create({ title: 'Сайт', stageId: first.id })
    const closedAt = async () => (await api.deals.get({ id })).closedAt?.getTime() ?? 0
    await api.deals.setStatus({ id, status: 'won' })
    const original = await closedAt()
    // A move while closed is history too, and is not the closing.
    await api.deals.move({ id, stageId: second.id })
    await api.deals.setStatus({ id, status: 'open' })
    await api.deals.setStatus({ id, status: 'won', restore: true })
    expect(await closedAt()).toBe(original)
    await api.deals.setStatus({ id, status: 'open' })
    await api.deals.setStatus({ id, status: 'won' })
    expect(await closedAt()).not.toBe(original)
    // Nothing to restore for another status.
    await api.deals.setStatus({ id, status: 'open' })
    await api.deals.setStatus({ id, status: 'lost', restore: true })
    expect(await closedAt()).toBeGreaterThan(original)
  })

  it('lists the longest untouched deals first, across pages', async () => {
    const { api, first } = await workspaceWithPipeline()
    const ids = []
    for (const title of ['а', 'б', 'в']) ids.push((await api.deals.create({ title, stageId: first.id })).id)
    // The oldest deal is touched last, so creation order and activity order differ.
    await api.deals.addNote({ dealId: ids[0] as string, body: 'x' })
    const page = await api.deals.list({ sort: 'idle', limit: 2 })
    const rest = await api.deals.list({ sort: 'idle', limit: 2, cursor: page.nextCursor })
    expect([...page.items, ...rest.items].map((d) => d.title)).toEqual(['б', 'в', 'а'])
  })

  it('takes the old stage name only from its own workspace', async () => {
    const { api, first, second } = await workspaceWithPipeline()
    const { id } = await api.deals.create({ title: 'Сайт', stageId: first.id })
    await api.deals.move({ id, stageId: second.id })
    const moved = (await api.timeline.list({ record: { dealId: id } })).items.find((i) => i.type === 'stage_changed')
    expect(moved?.data).toEqual({ from: 'Нові', to: 'Пропозиція' })
  })

  it('does not let one workspace see or use what belongs to another', async () => {
    const ours = await workspaceWithPipeline()
    const theirs = await workspaceWithPipeline()
    const contact = await ours.api.contacts.create({ name: 'Олена', companyName: 'Явір' })
    const companyId = (await ours.api.contacts.get({ id: contact.id })).companyId as string
    const { id } = await ours.api.deals.create({ title: 'Сайт', stageId: ours.first.id })
    const mine = await theirs.api.deals.create({ title: 'Своя', stageId: theirs.first.id })
    const api = theirs.api

    await expect(api.deals.get({ id })).rejects.toThrow('NOT_FOUND')
    await expect(api.deals.move({ id, stageId: theirs.second.id })).rejects.toThrow('NOT_FOUND')
    await expect(api.deals.setStatus({ id, status: 'won' })).rejects.toThrow('NOT_FOUND')
    await expect(api.deals.update({ id, title: 'x' })).rejects.toThrow('NOT_FOUND')
    await expect(api.deals.addNote({ dealId: id, body: 'x' })).rejects.toThrow('NOT_FOUND')
    await expect(api.deals.board({ pipelineId: ours.pipeline.id })).rejects.toThrow('NOT_FOUND')
    await expect(api.deals.create({ title: 'x', stageId: ours.first.id })).rejects.toThrow('UNKNOWN_STAGE')
    await expect(api.deals.create({ title: 'x', stageId: theirs.first.id, companyId })).rejects.toThrow(
      'UNKNOWN_COMPANY',
    )
    await expect(api.deals.create({ title: 'x', stageId: theirs.first.id, ownerId: ours.userId })).rejects.toThrow(
      'UNKNOWN_OWNER',
    )
    await expect(api.deals.addContact({ dealId: mine.id, contactId: contact.id })).rejects.toThrow('NOT_FOUND')
    await expect(api.pipelines.updateStage({ id: ours.first.id, name: 'x' })).rejects.toThrow('NOT_FOUND')
    await expect(api.pipelines.deleteStage({ id: ours.first.id })).rejects.toThrow('NOT_FOUND')
    await expect(api.pipelines.addStage({ pipelineId: ours.pipeline.id, name: 'x', probability: 1 })).rejects.toThrow(
      'NOT_FOUND',
    )
    await api.deals.delete({ ids: [id] })
    await api.deals.assign({ ids: [id], ownerId: theirs.userId })
    expect(await ours.api.deals.get({ id })).toMatchObject({ ownerId: ours.userId, title: 'Сайт' })
    expect((await api.timeline.list({ record: { dealId: id } })).items).toEqual([])
  })
})
