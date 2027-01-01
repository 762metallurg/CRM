import type {
  dealBoardSchema,
  dealCreateSchema,
  dealListSchema,
  dealStatusSchema,
  dealUpdateSchema,
} from '@nytka/shared'
import { boardColumnSize, maxDealContacts, normalizeText, timeZone } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { type AnyColumn, and, asc, desc, eq, inArray, isNotNull, isNull, type SQL, sql } from 'drizzle-orm'
import type { SelectedFields } from 'drizzle-orm/pg-core'
import type { z } from 'zod'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import { decodeCursor, encodeCursor } from '../../platform/cursor.ts'
import { notEnded } from '../calendar/index.ts'
// Read-only joins: a meeting with a deal's contact is a next step of the deal.
import { calendarEvent, calendarEventContact, testPrefix } from '../calendar/schema.ts'
import { meetingShared } from '../calendar/visibility.ts'
import { assertCompany, findOrCreateCompany, matchesSearch, touchContact } from '../contacts/index.ts'
// Read-only joins, for showing names and each deal's next step.
import { company, contact } from '../contacts/schema.ts'
import { assertMember, user } from '../identity/index.ts'
import { task } from '../tasks/schema.ts'
import { insertNote, type NewActivity, recordActivities } from '../timeline/index.ts'
import { deal, dealContact, dealStageHistory, pipeline, stage } from './schema.ts'

const live = (ctx: ServiceContext) => and(eq(deal.workspaceId, ctx.workspaceId), isNull(deal.deletedAt))
const byTitle = sql`${deal.title} collate "uk-x-icu"`
const notFound = () => new TRPCError({ code: 'NOT_FOUND' })

export interface NextStep {
  kind: 'task' | 'meeting'
  id: string
  /** Empty for a meeting with no name. */
  title: string
  /** A task's due day and time; a meeting's day when it lasts all day, else its start. */
  dueOn: string | null
  dueAt: string | null
  /** A meeting made up by the simulator. */
  test: boolean
}

const openTaskOfDeal = sql`${task.workspaceId} = ${deal.workspaceId} and ${task.dealId} = ${deal.id}
  and ${task.doneAt} is null and ${task.deletedAt} is null
  and not exists (select 1 from ${contact} where ${contact.id} = ${task.contactId} and ${contact.deletedAt} is not null)`

/** A meeting still ahead, or going on, with one of the deal's contacts. */
const openMeetingOfDeal = (
  ctx: ServiceContext,
) => sql`${calendarEvent.workspaceId} = ${deal.workspaceId} and ${notEnded()}
  and ${meetingShared(ctx) ?? sql`true`} and exists (
  select 1 from ${calendarEventContact}
  inner join ${dealContact} on ${dealContact.workspaceId} = ${calendarEventContact.workspaceId}
    and ${dealContact.contactId} = ${calendarEventContact.contactId}
  inner join ${contact} on ${contact.id} = ${dealContact.contactId} and ${contact.deletedAt} is null
  where ${calendarEventContact.workspaceId} = ${deal.workspaceId}
    and ${calendarEventContact.eventId} = ${calendarEvent.id} and ${dealContact.dealId} = ${deal.id})`

const moment = (column: AnyColumn) => sql`to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')`

const columns = (ctx: ServiceContext) => ({
  id: deal.id,
  title: deal.title,
  amount: deal.amount,
  currency: deal.currency,
  status: deal.status,
  pipelineId: deal.pipelineId,
  stageId: deal.stageId,
  stageName: stage.name,
  companyId: company.id,
  companyName: company.name,
  ownerId: deal.ownerId,
  ownerName: user.name,
  expectedCloseOn: deal.expectedCloseOn,
  lastActivityAt: deal.lastActivityAt,
  createdAt: deal.createdAt,
  /**
   * The open task or meeting that comes soonest, in the order of days and then times; a date-only one comes first
   * on its day, and an undated task last. An open deal without either is flagged.
   */
  nextStep: sql<NextStep | null>`(select step from (
    select json_build_object('kind', 'task', 'id', ${task.id}, 'title', ${task.title}, 'dueOn', ${task.dueOn},
        'dueAt', ${moment(task.dueAt)}, 'test', false) as step,
      ${task.dueOn} as day, ${task.dueAt} as at, ${task.id} as id
    from ${task} where ${openTaskOfDeal}
    union all
    select json_build_object('kind', 'meeting', 'id', ${calendarEvent.id}, 'title', ${calendarEvent.title},
        'dueOn', case when ${calendarEvent.allDay} then (${calendarEvent.startsAt} at time zone 'UTC')::date end,
        'dueAt', case when not ${calendarEvent.allDay} then ${moment(calendarEvent.startsAt)} end,
        'test', starts_with(${calendarEvent.externalId}, ${testPrefix})),
      case when ${calendarEvent.allDay} then (${calendarEvent.startsAt} at time zone 'UTC')::date
        else (${calendarEvent.startsAt} at time zone ${timeZone})::date end,
      case when not ${calendarEvent.allDay} then ${calendarEvent.startsAt} end,
      ${calendarEvent.id}
    from ${calendarEvent} where ${openMeetingOfDeal(ctx)}
  ) as steps order by day nulls last, at nulls first, id limit 1)`,
})

const selectDeals = <T extends SelectedFields>(ctx: ServiceContext, extra: T) =>
  ctx.db
    .select({ ...columns(ctx), ...extra })
    .from(deal)
    .innerJoin(stage, eq(stage.id, deal.stageId))
    .leftJoin(company, and(eq(company.id, deal.companyId), isNull(company.deletedAt)))
    .leftJoin(user, eq(user.id, deal.ownerId))

/** The open deals of a pipeline by stage. Counts and totals cover every deal; `items` only the latest ones. */
export async function getBoard(ctx: ServiceContext, input: z.infer<typeof dealBoardSchema>) {
  const shown = and(
    live(ctx),
    eq(deal.pipelineId, input.pipelineId),
    eq(deal.status, 'open'),
    input.ownerIds?.length ? inArray(deal.ownerId, input.ownerIds) : undefined,
  )
  const stages = await ctx.db
    .select({ id: stage.id, name: stage.name, probability: stage.probability })
    .from(stage)
    .innerJoin(pipeline, eq(pipeline.id, stage.pipelineId))
    .where(
      and(
        eq(stage.workspaceId, ctx.workspaceId),
        eq(stage.pipelineId, input.pipelineId),
        isNull(stage.deletedAt),
        isNull(pipeline.deletedAt),
      ),
    )
    .orderBy(asc(stage.position), asc(stage.id))
  if (stages.length === 0) throw notFound()

  const totals = await ctx.db
    .select({
      stageId: deal.stageId,
      currency: deal.currency,
      count: sql<number>`count(*)::int`,
      amount: sql<number>`sum(${deal.amount})::float8`,
    })
    .from(deal)
    .where(shown)
    .groupBy(deal.stageId, deal.currency)
    .orderBy(deal.currency)

  const ranked = ctx.db
    .select({
      id: deal.id,
      rank: sql<number>`row_number() over (partition by ${deal.stageId}
        order by ${deal.lastActivityAt} desc, ${deal.id} desc)`.as('rank'),
    })
    .from(deal)
    .where(shown)
    .as('ranked')
  const items = await selectDeals(ctx, {})
    .where(
      and(
        live(ctx),
        inArray(
          deal.id,
          ctx.db.select({ id: ranked.id }).from(ranked).where(sql`${ranked.rank} <= ${boardColumnSize}`),
        ),
      ),
    )
    .orderBy(sql`${deal.lastActivityAt} desc`, sql`${deal.id} desc`)

  return {
    stages: stages.map((s) => {
      const own = totals.filter((t) => t.stageId === s.id)
      return {
        ...s,
        count: own.reduce((sum, t) => sum + t.count, 0),
        totals: own.map(({ currency, amount }) => ({ currency, amount })),
        items: items.filter((item) => item.stageId === s.id),
      }
    }),
  }
}

// Sort values go into cursors as text; `after` casts them back.
const sorts: Record<
  z.infer<typeof dealListSchema>['sort'],
  { order: SQL[]; value: SQL<string>; after: (v: string, id: string) => SQL }
> = {
  created: {
    order: [sql`${deal.id} desc`],
    value: sql<string>`''`,
    after: (_, id) => sql`${deal.id} < ${id}`,
  },
  title: {
    order: [byTitle, sql`${deal.id}`],
    value: sql<string>`${deal.title}`,
    after: (v, id) => sql`(${byTitle}, ${deal.id}) > (${v} collate "uk-x-icu", ${id})`,
  },
  amount: {
    order: [sql`${deal.amount} desc`, sql`${deal.id} desc`],
    value: sql<string>`${deal.amount}::text`,
    after: (v, id) => sql`(${deal.amount}, ${deal.id}) < (${v}::bigint, ${id})`,
  },
  idle: {
    order: [sql`${deal.lastActivityAt}`, sql`${deal.id}`],
    value: sql<string>`${deal.lastActivityAt}::text`,
    after: (v, id) => sql`(${deal.lastActivityAt}, ${deal.id}) > (${v}::timestamptz, ${id})`,
  },
  close: {
    order: [sql`coalesce(${deal.expectedCloseOn}, 'infinity')`, sql`${deal.id}`],
    value: sql<string>`coalesce(${deal.expectedCloseOn}, 'infinity')::text`,
    after: (v, id) => sql`(coalesce(${deal.expectedCloseOn}, 'infinity'), ${deal.id}) > (${v}::date, ${id})`,
  },
}

export async function listDeals(ctx: ServiceContext, input: z.infer<typeof dealListSchema>) {
  const sort = sorts[input.sort]
  const after = input.cursor ? decodeCursor(input.cursor) : null
  const rows = await selectDeals(ctx, { sortValue: sort.value })
    .where(
      and(
        live(ctx),
        matchesSearch(deal.searchText, input.q),
        input.pipelineId ? eq(deal.pipelineId, input.pipelineId) : undefined,
        input.status ? eq(deal.status, input.status) : undefined,
        input.ownerIds?.length ? inArray(deal.ownerId, input.ownerIds) : undefined,
        input.companyId ? eq(deal.companyId, input.companyId) : undefined,
        input.contactId
          ? sql`exists (select 1 from ${dealContact} where ${dealContact.workspaceId} = ${deal.workspaceId}
              and ${dealContact.dealId} = ${deal.id} and ${dealContact.contactId} = ${input.contactId})`
          : undefined,
        input.noNextStep
          ? and(
              eq(deal.status, 'open'),
              sql`not exists (select 1 from ${task} where ${openTaskOfDeal})`,
              sql`not exists (select 1 from ${calendarEvent} where ${openMeetingOfDeal(ctx)})`,
            )
          : undefined,
        after ? sort.after(...after) : undefined,
      ),
    )
    .orderBy(...sort.order)
    .limit(input.limit + 1)

  const page = rows.slice(0, input.limit)
  const last = page.at(-1)
  return {
    items: page.map(({ sortValue: _, ...item }) => item),
    nextCursor: rows.length > input.limit && last ? encodeCursor(last.sortValue, last.id) : null,
  }
}

const contactsOf = (db: ServiceContext['db'] | Tx, ctx: ServiceContext, dealId: string) =>
  db
    .select({ id: contact.id, name: contact.name })
    .from(dealContact)
    .innerJoin(contact, eq(contact.id, dealContact.contactId))
    .where(and(eq(dealContact.workspaceId, ctx.workspaceId), eq(dealContact.dealId, dealId), isNull(contact.deletedAt)))
    .orderBy(asc(dealContact.createdAt), asc(contact.id))

export async function getDeal(ctx: ServiceContext, id: string) {
  const [row] = await selectDeals(ctx, { closedAt: deal.closedAt, lostReason: deal.lostReason }).where(
    and(live(ctx), eq(deal.id, id)),
  )
  if (!row) throw notFound()
  return { ...row, contacts: await contactsOf(ctx.db, ctx, id) }
}

/** The records a timeline entry about this deal belongs to, besides the deal itself. */
const about = async (tx: Tx, ctx: ServiceContext, row: { id: string; companyId: string | null }) => ({
  dealId: row.id,
  companyId: row.companyId,
  contactId: (await contactsOf(tx, ctx, row.id).limit(1))[0]?.id ?? null,
})

/** The timeline entries for deals moved together, when their stage is deleted. The caller has locked them. */
export async function recordStageMoves(
  tx: Tx,
  ctx: ServiceContext,
  moved: { id: string; companyId: string | null }[],
  data: { from: string; to: string },
) {
  if (moved.length === 0) return
  // The same contact `about` picks, for every deal at once.
  const first = await tx
    .selectDistinctOn([dealContact.dealId], { dealId: dealContact.dealId, contactId: contact.id })
    .from(dealContact)
    .innerJoin(contact, eq(contact.id, dealContact.contactId))
    .where(
      and(
        eq(dealContact.workspaceId, ctx.workspaceId),
        inArray(
          dealContact.dealId,
          moved.map((d) => d.id),
        ),
        isNull(contact.deletedAt),
      ),
    )
    .orderBy(dealContact.dealId, asc(dealContact.createdAt), asc(contact.id))
  const contacts = new Map(first.map((row) => [row.dealId, row.contactId]))
  await recordActivities(
    tx,
    ctx,
    moved.map((d) => ({
      type: 'stage_changed',
      dealId: d.id,
      companyId: d.companyId,
      contactId: contacts.get(d.id) ?? null,
      data,
    })),
  )
}

/** Locks a live deal of this workspace for a change. */
async function lockDeal(tx: Tx, ctx: ServiceContext, id: string) {
  const [row] = await tx
    .select()
    .from(deal)
    .where(and(live(ctx), eq(deal.id, id)))
    .for('update')
  if (!row) throw notFound()
  return row
}

/** A stage a deal can be put into. Locked so that it is not deleted before the deal arrives. */
async function openStage(tx: Tx, ctx: ServiceContext, stageId: string) {
  const [row] = await tx
    .select({ id: stage.id, pipelineId: stage.pipelineId, name: stage.name })
    .from(stage)
    .innerJoin(pipeline, eq(pipeline.id, stage.pipelineId))
    .where(
      and(
        eq(stage.workspaceId, ctx.workspaceId),
        eq(stage.id, stageId),
        isNull(stage.deletedAt),
        isNull(pipeline.deletedAt),
      ),
    )
    .for('share', { of: [stage, pipeline] })
  if (!row) throw new TRPCError({ code: 'BAD_REQUEST', message: 'UNKNOWN_STAGE' })
  return row
}

const recordHistory = (tx: Tx, ctx: ServiceContext, row: Omit<typeof dealStageHistory.$inferInsert, 'workspaceId'>) =>
  tx.insert(dealStageHistory).values({ ...row, workspaceId: ctx.workspaceId, changedById: ctx.userId })

async function companyIdFor(
  tx: Tx,
  ctx: ServiceContext,
  input: { companyId?: string | null; companyName?: string | null },
) {
  if (input.companyId) {
    await assertCompany(tx, ctx, input.companyId)
    return input.companyId
  }
  return input.companyName ? findOrCreateCompany(tx, ctx, input.companyName) : null
}

export async function createDeal(ctx: ServiceContext, input: z.infer<typeof dealCreateSchema>) {
  const { contactIds, companyName, ...fields } = input
  return ctx.db.transaction(async (tx) => {
    // Also the creator, when nobody is named: someone being removed must not be left owning anything.
    const ownerId = input.ownerId ?? ctx.userId
    await assertMember(tx, ctx.workspaceId, ownerId)
    if (companyName) await assertMember(tx, ctx.workspaceId, ctx.userId)
    const target = await openStage(tx, ctx, input.stageId)
    let companyId = await companyIdFor(tx, ctx, input)
    const linked = []
    for (const contactId of new Set(contactIds)) linked.push(await touchContact(tx, ctx, contactId))
    // A deal with a contact and no company is with that contact's company.
    if (!companyId && input.companyId === undefined && !companyName) companyId = linked[0]?.companyId ?? null

    const [row] = await tx
      .insert(deal)
      .values({
        ...fields,
        workspaceId: ctx.workspaceId,
        pipelineId: target.pipelineId,
        companyId,
        ownerId,
        searchText: normalizeText(input.title),
      })
      .returning({ id: deal.id })
    if (!row) throw new Error('deal insert returned no row')
    if (linked.length)
      await tx
        .insert(dealContact)
        .values(linked.map((c) => ({ workspaceId: ctx.workspaceId, dealId: row.id, contactId: c.id })))
    await recordHistory(tx, ctx, { dealId: row.id, pipelineId: target.pipelineId, stageId: target.id, status: 'open' })
    await recordActivities(tx, ctx, [
      {
        type: 'deal_created',
        dealId: row.id,
        companyId,
        contactId: linked[0]?.id ?? null,
        data: { stage: target.name },
      },
    ])
    return row
  })
}

export async function updateDeal(ctx: ServiceContext, input: z.infer<typeof dealUpdateSchema>) {
  const { id, companyName, ...changes } = input
  await ctx.db.transaction(async (tx) => {
    // Memberships before rows, the order a removal takes them in, or the two can deadlock.
    if (changes.ownerId) await assertMember(tx, ctx.workspaceId, changes.ownerId)
    if (companyName) await assertMember(tx, ctx.workspaceId, ctx.userId)
    await lockDeal(tx, ctx, id)
    if (changes.companyId || companyName !== undefined)
      changes.companyId = await companyIdFor(tx, ctx, { companyId: changes.companyId, companyName })
    await tx
      .update(deal)
      .set({
        ...changes,
        ...(changes.title === undefined ? {} : { searchText: normalizeText(changes.title) }),
        updatedAt: new Date(),
      })
      .where(and(live(ctx), eq(deal.id, id)))
  })
}

export async function moveDeal(ctx: ServiceContext, id: string, stageId: string) {
  await ctx.db.transaction(async (tx) => {
    const current = await lockDeal(tx, ctx, id)
    if (current.stageId === stageId) return
    const target = await openStage(tx, ctx, stageId)
    const [from] = await tx
      .select({ name: stage.name })
      .from(stage)
      .where(and(eq(stage.workspaceId, ctx.workspaceId), eq(stage.id, current.stageId)))
    const now = new Date()
    await tx
      .update(deal)
      .set({ pipelineId: target.pipelineId, stageId, lastActivityAt: now, updatedAt: now })
      .where(and(live(ctx), eq(deal.id, id)))
    await recordHistory(tx, ctx, { dealId: id, pipelineId: target.pipelineId, stageId, status: current.status })
    await recordActivities(tx, ctx, [
      { type: 'stage_changed', ...(await about(tx, ctx, current)), data: { from: from?.name, to: target.name } },
    ])
  })
}

const statusActivity = { won: 'deal_won', lost: 'deal_lost', open: 'deal_reopened' } as const satisfies Record<
  string,
  NewActivity['type']
>

/** When the deal was last closed this way, looking back over the time it has been open since. */
async function closedBefore(tx: Tx, ctx: ServiceContext, dealId: string, status: 'won' | 'lost') {
  const history = await tx
    .select({ status: dealStageHistory.status, changedAt: dealStageHistory.changedAt })
    .from(dealStageHistory)
    .where(and(eq(dealStageHistory.workspaceId, ctx.workspaceId), eq(dealStageHistory.dealId, dealId)))
    .orderBy(desc(dealStageHistory.id))
  // Stage moves of a closed deal are in the history too, so the closing is the oldest row of its run.
  let closed: Date | undefined
  for (const row of history) {
    if (row.status === status) closed = row.changedAt
    else if (closed || row.status !== 'open') break
  }
  return closed
}

export async function setDealStatus(ctx: ServiceContext, input: z.infer<typeof dealStatusSchema>) {
  const { id, status } = input
  await ctx.db.transaction(async (tx) => {
    const current = await lockDeal(tx, ctx, id)
    if (current.status === status) return
    const lostReason = status === 'lost' ? input.lostReason || null : null
    const now = new Date()
    const closedAt = status === 'open' ? null : (input.restore && (await closedBefore(tx, ctx, id, status))) || now
    await tx
      .update(deal)
      .set({ status, lostReason, closedAt, lastActivityAt: now, updatedAt: now })
      .where(and(live(ctx), eq(deal.id, id)))
    await recordHistory(tx, ctx, {
      dealId: id,
      pipelineId: current.pipelineId,
      stageId: current.stageId,
      status,
      // An Undo puts the closing back where it was, so that reports do not count it in a second month.
      changedAt: closedAt ?? now,
    })
    await recordActivities(tx, ctx, [
      {
        type: statusActivity[status],
        ...(await about(tx, ctx, current)),
        data: lostReason ? { reason: lostReason } : {},
      },
    ])
    // Also for an Undo: the rules may not have got to the win before it was taken back. None acts twice.
    if (status === 'won' && closedAt) {
      const event = { type: 'deal.won', workspaceId: ctx.workspaceId, dealId: id } as const
      await ctx.jobs?.emit(tx, { ...event, closedAt: closedAt.toISOString() })
    }
  })
}

export async function addDealContact(ctx: ServiceContext, dealId: string, contactId: string) {
  await ctx.db.transaction(async (tx) => {
    await lockDeal(tx, ctx, dealId)
    await touchContact(tx, ctx, contactId)
    const linked = await contactsOf(tx, ctx, dealId)
    if (linked.length >= maxDealContacts) throw new TRPCError({ code: 'BAD_REQUEST', message: 'TOO_MANY_CONTACTS' })
    await tx.insert(dealContact).values({ workspaceId: ctx.workspaceId, dealId, contactId }).onConflictDoNothing()
  })
}

export async function removeDealContact(ctx: ServiceContext, dealId: string, contactId: string) {
  await ctx.db
    .delete(dealContact)
    .where(
      and(
        eq(dealContact.workspaceId, ctx.workspaceId),
        eq(dealContact.dealId, dealId),
        eq(dealContact.contactId, contactId),
      ),
    )
}

export async function setDealsDeleted(ctx: ServiceContext, ids: string[], deleted: boolean) {
  await ctx.db.transaction(async (tx) => {
    // A deal that comes back would bring its deleted pipeline with it, which only the owner may do.
    if (!deleted && ctx.role !== 'owner') {
      const [gone] = await tx
        .select({ id: deal.id })
        .from(deal)
        .innerJoin(pipeline, eq(pipeline.id, deal.pipelineId))
        .where(and(eq(deal.workspaceId, ctx.workspaceId), inArray(deal.id, ids), isNotNull(pipeline.deletedAt)))
        .limit(1)
      if (gone) throw new TRPCError({ code: 'FORBIDDEN' })
    }
    const rows = await tx
      .update(deal)
      .set({ deletedAt: deleted ? new Date() : null, updatedAt: new Date() })
      .where(and(eq(deal.workspaceId, ctx.workspaceId), inArray(deal.id, ids)))
      .returning({ pipelineId: deal.pipelineId })
    // A pipeline can be deleted once its deals are. A deal that comes back brings it along, or it would be in
    // a pipeline that nothing shows.
    if (!deleted && rows.length > 0)
      await tx
        .update(pipeline)
        .set({ deletedAt: null })
        .where(
          and(
            eq(pipeline.workspaceId, ctx.workspaceId),
            inArray(
              pipeline.id,
              rows.map((r) => r.pipelineId),
            ),
          ),
        )
  })
}

export async function assignDeals(ctx: ServiceContext, ids: string[], ownerId: string | null) {
  await ctx.db.transaction(async (tx) => {
    if (ownerId) await assertMember(tx, ctx.workspaceId, ownerId)
    await tx
      .update(deal)
      .set({ ownerId, updatedAt: new Date() })
      .where(and(live(ctx), inArray(deal.id, ids)))
  })
}

export async function addDealNote(ctx: ServiceContext, dealId: string, body: string) {
  await ctx.db.transaction(async (tx) => {
    const current = await lockDeal(tx, ctx, dealId)
    await tx
      .update(deal)
      .set({ lastActivityAt: new Date() })
      .where(and(live(ctx), eq(deal.id, dealId)))
    const noteId = await insertNote(tx, ctx, body)
    // No contact: a note about a deal is not hidden when one of its contacts is deleted.
    await recordActivities(tx, ctx, [{ type: 'note', dealId, companyId: current.companyId, noteId }])
  })
}

/**
 * The deal a task is linked to, or undefined when there is no live one in this workspace. `active` marks it as
 * just touched.
 */
export async function dealForTask(tx: Tx, ctx: ServiceContext, id: string, active = false) {
  const [row] = await tx
    .select({ id: deal.id, companyId: deal.companyId })
    .from(deal)
    .where(and(live(ctx), eq(deal.id, id)))
    .for('update')
  if (!row) return undefined
  if (active)
    await tx
      .update(deal)
      .set({ lastActivityAt: new Date() })
      .where(and(live(ctx), eq(deal.id, id)))
  return about(tx, ctx, row)
}
