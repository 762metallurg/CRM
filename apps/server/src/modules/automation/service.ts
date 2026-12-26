import type { ruleCreateSchema, ruleUpdateSchema } from '@nytka/shared'
import { maxRules, type RuleDefinition } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { and, asc, desc, eq, isNull, sql } from 'drizzle-orm'
import type { z } from 'zod'
import type { ServiceContext, Tx } from '../../platform/context.ts'
import { assertMember } from '../identity/index.ts'
import { automationRule, automationRun } from './schema.ts'

const runsShown = 50

const live = (ctx: ServiceContext) =>
  and(eq(automationRule.workspaceId, ctx.workspaceId), isNull(automationRule.deletedAt))

export const listRules = (ctx: ServiceContext) =>
  ctx.db
    .select({
      id: automationRule.id,
      name: automationRule.name,
      enabled: automationRule.enabled,
      definition: automationRule.definition,
    })
    .from(automationRule)
    .where(live(ctx))
    .orderBy(asc(automationRule.id))

async function assertAssignees(tx: Tx, ctx: ServiceContext, definition: RuleDefinition) {
  for (const action of definition.actions) {
    if (action.type === 'create_task' && action.assignee !== 'owner') {
      await assertMember(tx, ctx.workspaceId, action.assignee)
    }
  }
}

export const createRule = (ctx: ServiceContext, input: z.infer<typeof ruleCreateSchema>) =>
  ctx.db.transaction(async (tx) => {
    await assertAssignees(tx, ctx, input.definition)
    const [existing] = await tx.select({ count: sql<number>`count(*)::int` }).from(automationRule).where(live(ctx))
    if ((existing?.count ?? 0) >= maxRules) throw new TRPCError({ code: 'BAD_REQUEST', message: 'TOO_MANY_RULES' })
    const [row] = await tx
      .insert(automationRule)
      .values({ ...input, workspaceId: ctx.workspaceId })
      .returning({ id: automationRule.id })
    if (!row) throw new Error('rule insert returned no row')
    return row
  })

async function change(tx: Tx | ServiceContext['db'], ctx: ServiceContext, id: string, values: object) {
  const rows = await tx
    .update(automationRule)
    .set({ ...values, updatedAt: new Date() })
    .where(and(live(ctx), eq(automationRule.id, id)))
    .returning({ id: automationRule.id })
  if (rows.length === 0) throw new TRPCError({ code: 'NOT_FOUND' })
}

export const updateRule = (ctx: ServiceContext, { id, ...values }: z.infer<typeof ruleUpdateSchema>) =>
  ctx.db.transaction(async (tx) => {
    await assertAssignees(tx, ctx, values.definition)
    await change(tx, ctx, id, values)
  })

export const setRuleEnabled = (ctx: ServiceContext, id: string, enabled: boolean) =>
  change(ctx.db, ctx, id, { enabled })

export const deleteRule = (ctx: ServiceContext, id: string) => change(ctx.db, ctx, id, { deletedAt: new Date() })

export async function restoreRule(ctx: ServiceContext, id: string) {
  await ctx.db
    .update(automationRule)
    .set({ deletedAt: null, updatedAt: new Date() })
    .where(and(eq(automationRule.workspaceId, ctx.workspaceId), eq(automationRule.id, id)))
}

/** The latest runs, newest first. */
export const listRuns = (ctx: ServiceContext, ruleId?: string) =>
  ctx.db
    .select({
      id: automationRun.id,
      ruleId: automationRun.ruleId,
      ruleName: automationRule.name,
      status: automationRun.status,
      reason: automationRun.reason,
      subject: automationRun.subject,
      dealId: automationRun.dealId,
      conversationId: automationRun.conversationId,
      createdAt: automationRun.createdAt,
    })
    .from(automationRun)
    .innerJoin(automationRule, eq(automationRule.id, automationRun.ruleId))
    .where(and(eq(automationRun.workspaceId, ctx.workspaceId), ruleId ? eq(automationRun.ruleId, ruleId) : undefined))
    .orderBy(desc(automationRun.id))
    .limit(runsShown)
