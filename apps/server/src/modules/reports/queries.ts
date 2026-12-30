// Reads other modules' tables, and only reads them.
//
// A past month is rebuilt from the stage history: where each deal stood when the month ended. Amounts, currencies
// and stage probabilities have no history, so today's are used.
import { type Currency, conversionDays, type reportSchema, staleDealDays, timeZone } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { type SQL, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { ServiceContext } from '../../platform/context.ts'
import { dealActiveSince } from '../deals/index.ts'
import { deal, dealStageHistory, pipeline, stage } from '../deals/schema.ts'

const staleShown = 10

/** The first moment of the month, and of the one after it. */
const bounds = (month: string) => ({
  start: sql`(${`${month}-01`}::date::timestamp at time zone ${timeZone})`,
  end: sql`((${`${month}-01`}::date + interval '1 month')::timestamp at time zone ${timeZone})`,
})

export function monthBefore(month: string) {
  const date = new Date(`${month}-01T00:00:00Z`)
  date.setUTCMonth(date.getUTCMonth() - 1)
  return date.toISOString().slice(0, 7)
}

/** Where every live deal of the workspace stood just before `end`. */
const standing = (ctx: ServiceContext, end: SQL) => sql`
  select distinct on (${dealStageHistory.dealId})
    ${dealStageHistory.dealId} as deal_id, ${dealStageHistory.pipelineId} as pipeline_id,
    ${dealStageHistory.stageId} as stage_id, ${dealStageHistory.status} as status
  from ${dealStageHistory}
  inner join ${deal} on ${deal.id} = ${dealStageHistory.dealId} and ${deal.deletedAt} is null
  where ${dealStageHistory.workspaceId} = ${ctx.workspaceId} and ${dealStageHistory.changedAt} < ${end}
  order by ${dealStageHistory.dealId}, ${dealStageHistory.id} desc`

/** Typed by the caller: the queries here are written as SQL, and each says what it selects. */
const rows = async <T>(ctx: ServiceContext, query: SQL) =>
  ((await ctx.db.execute(query)) as unknown as { rows: T[] }).rows

/** Open deals of the pipeline at the end of the month, by the stage they were in. One currency. */
const openByStage = (ctx: ServiceContext, pipelineId: string, month: string, currency: Currency) =>
  rows<{ id: string; name: string; deleted: boolean; count: number; amount: number; weighted: number }>(
    ctx,
    sql`with standing as (${standing(ctx, bounds(month).end)}),
    open as (
      select standing.stage_id, ${deal.amount} as amount from standing
      inner join ${deal} on ${deal.id} = standing.deal_id and ${deal.currency} = ${currency}
      where standing.pipeline_id = ${pipelineId} and standing.status = 'open'
    )
    select ${stage.id} as id, ${stage.name} as name, ${stage.deletedAt} is not null as deleted,
      count(open.stage_id)::int as count, coalesce(sum(open.amount), 0)::float8 as amount,
      coalesce(sum(open.amount * ${stage.probability}) / 100, 0)::float8 as weighted
    from ${stage}
    left join open on open.stage_id = ${stage.id}
    where ${stage.workspaceId} = ${ctx.workspaceId} and ${stage.pipelineId} = ${pipelineId}
    group by ${stage.id}
    having ${stage.deletedAt} is null or count(open.stage_id) > 0
    order by ${stage.deletedAt} is not null, ${stage.position}, ${stage.id}`,
  )

/** How the deals closed within the month ended, and how long the won ones took. All currencies. */
async function closed(ctx: ServiceContext, pipelineId: string, month: string) {
  const { start, end } = bounds(month)
  const [row] = await rows<{ won: number; lost: number; days: number | null }>(
    ctx,
    sql`with standing as (${standing(ctx, end)}),
    closing as (
      select standing.status, ${deal.createdAt} as created_at,
        coalesce(
          -- The deal still knows when it closed, even after an Undo wrote the history again.
          case when ${deal.status} = standing.status and ${deal.closedAt} < ${end} then ${deal.closedAt} end,
          -- Otherwise the first row since it last stood any other way.
          (select min(h.changed_at) from ${dealStageHistory} h
           where h.workspace_id = ${ctx.workspaceId} and h.deal_id = standing.deal_id
             and h.status = standing.status and h.changed_at < ${end}
             and not exists (select 1 from ${dealStageHistory} o
               where o.workspace_id = h.workspace_id and o.deal_id = h.deal_id and o.id > h.id
                 and o.status <> standing.status and o.changed_at < ${end}))
        ) as closed_at
      from standing
      inner join ${deal} on ${deal.id} = standing.deal_id
      where standing.pipeline_id = ${pipelineId} and standing.status <> 'open'
    )
    select count(*) filter (where status = 'won')::int as won,
      count(*) filter (where status = 'lost')::int as lost,
      (avg(extract(epoch from closed_at - created_at)) filter (where status = 'won') / 86400)::float8 as days
    from closing where closed_at >= ${start}`,
  )
  const { won = 0, lost = 0, days = null } = row ?? {}
  return {
    won,
    lost,
    winRate: won + lost > 0 ? won / (won + lost) : null,
    cycleDays: days === null ? null : Math.round(days),
  }
}

/**
 * Of the deals created in the days before the month ended, how many got as far as each stage: entered it or a
 * later one, or were won.
 */
function conversion(ctx: ServiceContext, pipelineId: string, month: string) {
  const { end } = bounds(month)
  // The month under way has not ended yet.
  const until = sql`least(${end}, now())`
  return rows<{ id: string | null; name: string | null; count: number; total: number }>(
    ctx,
    sql`with standing as (${standing(ctx, end)}),
    cohort as (
      select ${dealStageHistory.dealId} as deal_id, max(${stage.position}) filter (where ${stage.deletedAt} is null) as reached,
        bool_or(standing.status = 'won') as won
      from ${dealStageHistory}
      inner join ${stage} on ${stage.id} = ${dealStageHistory.stageId}
      inner join standing on standing.deal_id = ${dealStageHistory.dealId} and standing.pipeline_id = ${pipelineId}
      inner join ${deal} on ${deal.id} = ${dealStageHistory.dealId}
        and ${deal.createdAt} >= ${until} - make_interval(days => ${conversionDays}::int)
      where ${dealStageHistory.workspaceId} = ${ctx.workspaceId}
        and ${dealStageHistory.pipelineId} = ${pipelineId} and ${dealStageHistory.changedAt} < ${end}
      group by ${dealStageHistory.dealId}
    )
    select id, name, count, total from (
      select ${stage.id} as id, ${stage.name} as name, ${stage.position} as position,
        -- Every deal of the cohort was at least at the start, even one only ever seen at a stage since deleted.
        count(cohort.deal_id) filter (where cohort.won or cohort.reached >= ${stage.position} or ${stage.position} =
          (select min(s.position) from ${stage} s where s.workspace_id = ${ctx.workspaceId}
            and s.pipeline_id = ${pipelineId} and s.deleted_at is null))::int as count,
        count(cohort.deal_id)::int as total
      from ${stage} left join cohort on true
      where ${stage.workspaceId} = ${ctx.workspaceId} and ${stage.pipelineId} = ${pipelineId}
        and ${stage.deletedAt} is null
      group by ${stage.id}
      union all
      -- The last bar: the deals won.
      select null, null, null, count(*) filter (where won)::int, count(*)::int from cohort
    ) as funnel order by position nulls last, id`,
  )
}

/** Open deals gone quiet, as of now, longest first. Activity is what automation rules count as activity. */
async function stale(ctx: ServiceContext, pipelineId: string) {
  const found = await rows<{
    id: string
    title: string
    amount: string
    currency: Currency
    stageName: string
    companyName: string | null
    days: number
    total: number
  }>(
    ctx,
    sql`select ${deal.id} as id, ${deal.title} as title, ${deal.amount} as amount, ${deal.currency} as currency,
      ${stage.name} as "stageName",
      (select c.name from company c where c.id = ${deal.companyId} and c.deleted_at is null) as "companyName",
      floor(extract(epoch from now() - ${dealActiveSince}) / 86400)::int as days,
      count(*) over ()::int as total
    from ${deal}
    inner join ${stage} on ${stage.id} = ${deal.stageId}
    where ${deal.workspaceId} = ${ctx.workspaceId} and ${deal.pipelineId} = ${pipelineId}
      and ${deal.deletedAt} is null and ${deal.status} = 'open'
      and ${dealActiveSince} < now() - make_interval(days => ${staleDealDays}::int)
    order by ${dealActiveSince}, ${deal.id}
    limit ${staleShown}`,
  )
  return {
    total: found[0]?.total ?? 0,
    items: found.map(({ total: _, amount, ...d }) => ({ ...d, amount: Number(amount) })),
  }
}

const sum = (list: { amount: number; weighted: number }[]) => ({
  value: list.reduce((total, s) => total + s.amount, 0),
  forecast: Math.round(list.reduce((total, s) => total + s.weighted, 0)),
})

export async function getReport(ctx: ServiceContext, input: z.infer<typeof reportSchema>) {
  const { pipelineId, month } = input
  const [found] = await rows<{ id: string }>(
    ctx,
    sql`select ${pipeline.id} as id from ${pipeline} where ${pipeline.workspaceId} = ${ctx.workspaceId}
      and ${pipeline.id} = ${pipelineId} and ${pipeline.deletedAt} is null`,
  )
  if (!found) throw new TRPCError({ code: 'NOT_FOUND' })

  const used = await rows<{ currency: Currency }>(
    ctx,
    // Also those of deals since moved away, which past months still count.
    sql`select distinct ${deal.currency} as currency from ${deal} where ${deal.workspaceId} = ${ctx.workspaceId}
      and ${deal.deletedAt} is null and exists (select 1 from ${dealStageHistory}
        where ${dealStageHistory.workspaceId} = ${deal.workspaceId} and ${dealStageHistory.dealId} = ${deal.id}
          and ${dealStageHistory.pipelineId} = ${pipelineId})
      order by currency`,
  )
  const currencies = used.map((row) => row.currency)
  // Ordered as the enum is, hryvnia first.
  const currency = input.currency && currencies.includes(input.currency) ? input.currency : (currencies[0] ?? 'UAH')
  const before = monthBefore(month)

  const [stages, stagesBefore, ended, endedBefore, funnel, idle] = await Promise.all([
    openByStage(ctx, pipelineId, month, currency),
    openByStage(ctx, pipelineId, before, currency),
    closed(ctx, pipelineId, month),
    closed(ctx, pipelineId, before),
    conversion(ctx, pipelineId, month),
    stale(ctx, pipelineId),
  ])

  return {
    currency,
    currencies,
    now: { ...sum(stages), ...ended },
    before: { ...sum(stagesBefore), ...endedBefore },
    stages: stages.map(({ id, name, deleted, count, amount }) => ({ id, name, deleted, count, amount })),
    conversion: funnel,
    stale: idle,
  }
}
