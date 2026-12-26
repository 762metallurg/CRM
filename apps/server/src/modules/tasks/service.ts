import type { Due, taskCreateSchema, taskListSchema, taskUpdateSchema } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { and, desc, eq, gte, inArray, isNotNull, isNull, lte, sql } from 'drizzle-orm'
import type { SelectedFields } from 'drizzle-orm/pg-core'
import type { z } from 'zod'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import { decodeCursor, encodeCursor } from '../../platform/cursor.ts'
import { assertCompany, touchContact } from '../contacts/index.ts'
// Read-only joins, for showing what a task is about.
import { company, contact } from '../contacts/schema.ts'
import { dealForTask } from '../deals/index.ts'
import { deal } from '../deals/schema.ts'
import { assertMember, user } from '../identity/index.ts'
import { recordActivities, removeTaskActivities } from '../timeline/index.ts'
import { task } from './schema.ts'

const live = (ctx: ServiceContext) => and(eq(task.workspaceId, ctx.workspaceId), isNull(task.deletedAt))
const notFound = () => new TRPCError({ code: 'NOT_FOUND' })

const columns = {
  id: task.id,
  title: task.title,
  dueOn: task.dueOn,
  dueAt: task.dueAt,
  doneAt: task.doneAt,
  assigneeId: task.assigneeId,
  assigneeName: user.name,
  contactId: task.contactId,
  contactName: contact.name,
  /** The task's own company, or else its deal's. */
  companyId: company.id,
  companyName: company.name,
  /** Set only when the task itself names a company, which then outranks its deal's. */
  ownCompanyId: task.companyId,
  dealId: task.dealId,
  dealTitle: deal.title,
  dealAmount: deal.amount,
  dealCurrency: deal.currency,
}

const selectTasks = <T extends SelectedFields>(ctx: ServiceContext, extra: T) =>
  ctx.db
    .select({ ...columns, ...extra })
    .from(task)
    .leftJoin(user, eq(user.id, task.assigneeId))
    .leftJoin(contact, eq(contact.id, task.contactId))
    .leftJoin(deal, eq(deal.id, task.dealId))
    .leftJoin(
      company,
      and(eq(company.id, sql`coalesce(${task.companyId}, ${deal.companyId})`), isNull(company.deletedAt)),
    )

/** Tasks about a deleted contact or deal are out of sight until it is restored. */
const visible = (ctx: ServiceContext) => and(live(ctx), isNull(contact.deletedAt), isNull(deal.deletedAt))

// Undated tasks come last; on a day, those without a time come first.
const day = sql`coalesce(${task.dueOn}, 'infinity')`
const moment = sql`coalesce(${task.dueAt}, '-infinity')`

export async function listTasks(ctx: ServiceContext, input: z.infer<typeof taskListSchema>) {
  const after = input.cursor ? decodeCursor(input.cursor) : null
  // Finished tasks are read as a log, latest first; the others as a plan, soonest first.
  const log = input.state === 'done'
  const [afterDay, afterMoment] = after?.[0].split('|') ?? []
  const rows = await selectTasks(ctx, {
    sortValue: log ? sql<string>`${task.doneAt}::text` : sql<string>`${day}::text || '|' || ${moment}::text`,
  })
    .where(
      and(
        visible(ctx),
        input.state === 'open' ? isNull(task.doneAt) : input.state === 'done' ? isNotNull(task.doneAt) : undefined,
        input.assigneeId ? eq(task.assigneeId, input.assigneeId) : undefined,
        input.contactId ? eq(task.contactId, input.contactId) : undefined,
        // A company's tasks include those of its deals.
        input.companyId ? sql`coalesce(${task.companyId}, ${deal.companyId}) = ${input.companyId}` : undefined,
        input.dealId ? eq(task.dealId, input.dealId) : undefined,
        input.from ? gte(task.dueOn, input.from) : undefined,
        input.to ? lte(task.dueOn, input.to) : undefined,
        !after
          ? undefined
          : log
            ? sql`(${task.doneAt}, ${task.id}) < (${after[0]}::timestamptz, ${after[1]})`
            : sql`(${day}, ${moment}, ${task.id}) > (${afterDay}::date, ${afterMoment}::timestamptz, ${after[1]})`,
      ),
    )
    .orderBy(...(log ? [desc(task.doneAt), desc(task.id)] : [day, moment, task.id]))
    .limit(input.limit + 1)

  const page = rows.slice(0, input.limit)
  const last = page.at(-1)
  return {
    items: page.map(({ sortValue: _, ...item }) => item),
    nextCursor: rows.length > input.limit && last ? encodeCursor(last.sortValue, last.id) : null,
  }
}

export async function getTask(ctx: ServiceContext, id: string) {
  const [row] = await selectTasks(ctx, {}).where(and(visible(ctx), eq(task.id, id)))
  if (!row) throw notFound()
  return row
}

const dueColumns = (due: Due | null | undefined) =>
  due === undefined ? {} : { dueOn: due?.on ?? null, dueAt: due?.at ? new Date(due.at) : null }

interface Links {
  contactId?: string | null
  companyId?: string | null
  dealId?: string | null
}

/** Ids arrive from the client, so each one is checked before it is stored. */
async function assertLinks(tx: Tx, ctx: ServiceContext, links: Links) {
  if (links.contactId) await touchContact(tx, ctx, links.contactId)
  if (links.companyId) await assertCompany(tx, ctx, links.companyId)
  if (links.dealId && !(await dealForTask(tx, ctx, links.dealId)))
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'UNKNOWN_DEAL' })
}

export async function createTask(ctx: ServiceContext, input: z.infer<typeof taskCreateSchema>) {
  const { due, assigneeId = ctx.userId, ...fields } = input
  return ctx.db.transaction(async (tx) => {
    if (assigneeId) await assertMember(tx, ctx.workspaceId, assigneeId)
    await assertLinks(tx, ctx, fields)
    const [row] = await tx
      .insert(task)
      .values({ ...fields, ...dueColumns(due), assigneeId, workspaceId: ctx.workspaceId })
      .returning({ id: task.id })
    if (!row) throw new Error('task insert returned no row')
    return row
  })
}

async function lockTask(tx: Tx, ctx: ServiceContext, id: string) {
  const [row] = await tx
    .select()
    .from(task)
    .where(and(live(ctx), eq(task.id, id)))
    .for('update')
  if (!row) throw notFound()
  return row
}

export async function updateTask(ctx: ServiceContext, input: z.infer<typeof taskUpdateSchema>) {
  const { id, due, ...changes } = input
  await ctx.db.transaction(async (tx) => {
    // The membership before the row, the order a removal takes them in.
    if (changes.assigneeId) await assertMember(tx, ctx.workspaceId, changes.assigneeId)
    await lockTask(tx, ctx, id)
    await assertLinks(tx, ctx, changes)
    await tx
      .update(task)
      .set({ ...changes, ...dueColumns(due), updatedAt: new Date() })
      .where(and(live(ctx), eq(task.id, id)))
  })
}

/** Finishing a task goes on the timeline of what it is about; reopening takes it off again. */
export async function setTaskDone(ctx: ServiceContext, id: string, done: boolean) {
  await ctx.db.transaction(async (tx) => {
    const current = await lockTask(tx, ctx, id)
    if (done === (current.doneAt !== null)) return
    await tx
      .update(task)
      .set({ doneAt: done ? new Date() : null, updatedAt: new Date() })
      .where(and(live(ctx), eq(task.id, id)))
    if (!done) return removeTaskActivities(tx, ctx, id)

    const onDeal = current.dealId ? await dealForTask(tx, ctx, current.dealId, true) : undefined
    const contactId = current.contactId ?? onDeal?.contactId ?? null
    const companyId = current.companyId ?? onDeal?.companyId ?? null
    if (!contactId && !companyId && !onDeal) return
    await recordActivities(tx, ctx, [
      {
        type: 'task_done',
        taskId: id,
        dealId: onDeal?.dealId ?? null,
        contactId,
        companyId,
        data: { title: current.title },
      },
    ])
  })
}

export async function setTasksDeleted(ctx: ServiceContext, ids: string[], deleted: boolean) {
  await ctx.db
    .update(task)
    .set({ deletedAt: deleted ? new Date() : null, updatedAt: new Date() })
    .where(and(eq(task.workspaceId, ctx.workspaceId), inArray(task.id, ids)))
}
