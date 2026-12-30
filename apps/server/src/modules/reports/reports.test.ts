import { sql } from 'drizzle-orm'
import { afterAll, describe, expect, it } from 'vitest'
import { createDb } from '../../platform/db.ts'
import { testDatabaseUrl } from '../../test/database.ts'
import { testMember, testWorkspace } from '../../test/workspace.ts'
import { monthBefore } from './queries.ts'

const db = createDb(testDatabaseUrl())
afterAll(() => db.$client.end())

async function setup() {
  const workspace = await testWorkspace(db)
  await workspace.api.pipelines.ensure({
    name: 'Продажі',
    stages: [
      { name: 'Нові', probability: 10 },
      { name: 'Кваліфіковані', probability: 30 },
      { name: 'Пропозиція', probability: 50 },
    ],
  })
  const [pipeline] = await workspace.api.pipelines.list()
  const [first, second, third] = pipeline?.stages ?? []
  if (!pipeline || !first || !second || !third) throw new Error('no stages')

  const deal = async (title: string, amount: number, currency: 'UAH' | 'USD' = 'UAH') =>
    (await workspace.api.deals.create({ title, stageId: first.id, amount, currency })).id

  /** Says when each thing that happened to a deal did: its creation, then every move and close, in order. */
  async function happened(id: string, ...days: string[]) {
    const history = await db.execute<{ id: string }>(
      sql`select id from deal_stage_history where deal_id = ${id} order by id`,
    )
    expect(history.rows).toHaveLength(days.length)
    for (const [i, row] of history.rows.entries())
      await db.execute(sql`update deal_stage_history set changed_at = ${`${days[i]}T12:00:00Z`} where id = ${row.id}`)
    await db.execute(sql`update deal set created_at = ${`${days[0]}T12:00:00Z`},
      closed_at = case when status = 'open' then null else ${`${days.at(-1)}T12:00:00Z`}::timestamptz end
      where id = ${id}`)
  }

  const report = (month: string, currency?: 'UAH' | 'USD' | 'EUR') =>
    workspace.api.reports.get({ pipelineId: pipeline.id, month, currency })

  return { ...workspace, pipeline, first, second, third, deal, happened, report }
}

describe('reports', () => {
  it('matches figures worked out by hand', async () => {
    const { api, second, third, deal, happened, report } = await setup()
    const a = await deal('A', 100_000)
    await api.deals.move({ id: a, stageId: second.id })
    await happened(a, '2026-01-10', '2026-03-05')
    const b = await deal('B', 200_000)
    await api.deals.move({ id: b, stageId: third.id })
    await api.deals.setStatus({ id: b, status: 'won' })
    await happened(b, '2026-02-01', '2026-02-15', '2026-03-11')
    const c = await deal('C', 300_000)
    await api.deals.setStatus({ id: c, status: 'lost' })
    await happened(c, '2026-03-01', '2026-03-20')
    await happened(await deal('D', 400_000), '2026-03-02')
    await happened(await deal('E', 500_000, 'USD'), '2026-03-03')
    const f = await deal('F', 70_000)
    await api.deals.setStatus({ id: f, status: 'won' })
    await happened(f, '2026-02-01', '2026-02-11')
    const gone = await deal('Видалена', 900_000)
    await happened(gone, '2026-03-04')
    await api.deals.delete({ ids: [gone] })
    await happened(await deal('Пізніша', 800_000), '2026-04-02')

    const march = await report('2026-03')
    expect(march.currencies).toEqual(['UAH', 'USD'])
    expect(march.currency).toBe('UAH')
    // A at Кваліфіковані (30%) and D at Нові (10%).
    expect(march.now).toEqual({ value: 500_000, forecast: 70_000, won: 1, lost: 1, winRate: 0.5, cycleDays: 38 })
    // At the end of February: A at Нові, B at Пропозиція (50%), and F won within the month.
    expect(march.before).toEqual({ value: 300_000, forecast: 110_000, won: 1, lost: 0, winRate: 1, cycleDays: 10 })
    expect(march.stages.map((s) => [s.name, s.count, s.amount])).toEqual([
      ['Нові', 1, 400_000],
      ['Кваліфіковані', 1, 100_000],
      ['Пропозиція', 0, 0],
    ])
    // Six deals created in the 90 days; A, B and F got further than the first stage.
    expect(march.conversion.map((s) => [s.name, s.count, s.total])).toEqual([
      ['Нові', 6, 6],
      ['Кваліфіковані', 3, 6],
      ['Пропозиція', 2, 6],
      [null, 2, 6],
    ])

    const dollars = await report('2026-03', 'USD')
    expect(dollars.now).toMatchObject({ value: 500_000, forecast: 50_000, winRate: 0.5 })
    // A currency with no deals is not one to count in.
    expect((await report('2026-03', 'EUR')).currency).toBe('UAH')
  })

  it('leaves a closed deal in the month it was closed, after a move and an undone reopening', async () => {
    const { api, second, deal, happened, report } = await setup()
    const moved = await deal('Переміщена', 100)
    await api.deals.setStatus({ id: moved, status: 'won' })
    await api.deals.move({ id: moved, stageId: second.id })
    await happened(moved, '2026-01-01', '2026-02-10', '2026-03-10')
    // Closing last happened in February, whatever the deal was done with since.
    await db.execute(sql`update deal set closed_at = '2026-02-10T12:00:00Z' where id = ${moved}`)
    expect((await report('2026-02')).now).toMatchObject({ won: 1, cycleDays: 40 })
    expect((await report('2026-03')).now).toMatchObject({ won: 0, winRate: null, cycleDays: null })

    await api.deals.setStatus({ id: moved, status: 'open' })
    await api.deals.setStatus({ id: moved, status: 'won', restore: true })
    expect((await report('2026-02')).now).toMatchObject({ won: 1 })
    expect((await report('2026-03')).now).toMatchObject({ won: 0 })
    // Reopened for good after that Undo: February still has the sale, and only February.
    await api.deals.setStatus({ id: moved, status: 'open' })
    expect((await report('2026-02')).now).toMatchObject({ won: 1 })
    expect((await report('2026-03')).now).toMatchObject({ won: 0 })
  })

  it('keeps each pipeline’s funnel and currencies to what happened in it', async () => {
    const { api, pipeline, second, third, deal, report } = await setup()
    const month = new Date().toISOString().slice(0, 7)
    await api.pipelines.create({ name: 'Інша', stages: [{ name: 'Старт', probability: 10 }] })
    const other = (await api.pipelines.list()).find((p) => p.id !== pipeline.id)
    const away = await deal('Переїхала', 100, 'USD')
    await api.deals.move({ id: away, stageId: other?.stages[0]?.id ?? '' })
    await api.deals.setStatus({ id: away, status: 'won' })

    const gone = await deal('Була далеко', 200)
    await api.deals.move({ id: gone, stageId: third.id })
    await api.pipelines.deleteStage({ id: third.id, moveToStageId: second.id })
    await api.pipelines.addStage({ pipelineId: pipeline.id, name: 'Нова', probability: 70 })

    const now = await report(month)
    // The deal that left is not in this funnel, and nobody entered the stage added since.
    expect(now.conversion.map((s) => [s.name, s.count, s.total])).toEqual([
      ['Нові', 1, 1],
      ['Кваліфіковані', 1, 1],
      ['Нова', 0, 1],
      [null, 0, 1],
    ])
    expect(now.currencies).toEqual(['UAH', 'USD'])
  })

  it('lists open deals gone quiet, longest first', async () => {
    const { deal, report } = await setup()
    const quiet = await deal('Тиха', 100)
    const quieter = await deal('Тихіша', 200)
    await deal('Жвава', 300)
    for (const [id, days] of [
      [quiet, 8],
      [quieter, 30],
    ] as const)
      await db.execute(sql`update deal set last_activity_at = now() - make_interval(days => ${days}::int)
        where id = ${id}`)
    const { stale } = await report('2026-03')
    expect(stale.total).toBe(2)
    expect(stale.items.map((d) => [d.title, d.days, d.amount])).toEqual([
      ['Тихіша', 30, 200],
      ['Тиха', 8, 100],
    ])
  })

  it('is open to members and closed to other workspaces', async () => {
    const { workspaceId, pipeline, report } = await setup()
    const member = await testMember(db, workspaceId)
    await expect(member.api.reports.get({ pipelineId: pipeline.id, month: '2026-03' })).resolves.toMatchObject({
      now: { value: 0, winRate: null },
    })
    const other = await testWorkspace(db)
    await expect(other.api.reports.get({ pipelineId: pipeline.id, month: '2026-03' })).rejects.toThrow('NOT_FOUND')
    await expect(report('2026-13')).rejects.toThrow()
  })

  it('steps back over the new year', () => {
    expect(monthBefore('2026-01')).toBe('2025-12')
    expect(monthBefore('2026-03')).toBe('2026-02')
  })
})
