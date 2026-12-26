// Runs rules. Each run is saved in one transaction with what it did, under a key that makes a repeat do nothing.
import type { RunReason, RunStatus } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { and, eq, inArray, isNull, ne, sql } from 'drizzle-orm'
import type { ServiceContext } from '../../platform/context.ts'
import type { Db } from '../../platform/db.ts'
import type { DomainEvent } from '../../platform/jobs.ts'
import { assertMember, ownerOf } from '../identity/index.ts'
import type { Messaging } from '../messaging/index.ts'
import { automationRule, automationRun } from './schema.ts'
import { dealIdle } from './triggers/deal-idle.ts'
import { dealWon } from './triggers/deal-won.ts'
import { telegramLead } from './triggers/telegram-lead.ts'

export type Rule = typeof automationRule.$inferSelect

/** Something that set a rule off. */
export interface Occasion {
  key: string
  subject: string
  dealId?: string
  conversationId?: string
  /** Set when the rule's conditions do not hold: it is logged and nothing is done. */
  skip?: RunReason
  /** Everyone who is given something, checked before any record is locked (see `assertMember`). */
  assignees: (string | null)[]
  /** Acts as the workspace owner, inside the transaction that logs the run. */
  act(ctx: ServiceContext): Promise<void>
}

/** A run given up on, to put in the log. Any other error is thrown on, so that the job is tried again. */
export class RunStopped extends Error {
  status: 'skipped' | 'failed'
  reason: RunReason
  constructor(status: 'skipped' | 'failed', reason: RunReason) {
    super(reason)
    this.status = status
    this.reason = reason
  }
}

const stopOf = (error: unknown) => {
  if (error instanceof RunStopped) return error
  if (!(error instanceof TRPCError)) return null
  const reason: RunReason =
    error.message === 'UNKNOWN_OWNER'
      ? 'assignee_missing'
      : error.message === 'UNKNOWN_STAGE'
        ? 'stage_missing'
        : 'error'
  return new RunStopped('failed', reason)
}

async function run(db: Db, rule: Rule, occasion: Occasion) {
  const { key, subject, dealId, conversationId } = occasion
  const { workspaceId } = rule
  const row = { workspaceId, ruleId: rule.id, key, subject, dealId, conversationId }
  const log = (status: RunStatus, reason?: RunReason) =>
    db
      .insert(automationRun)
      .values({ ...row, status, reason })
      .onConflictDoNothing()
  if (occasion.skip) return void (await log('skipped', occasion.skip))

  try {
    await db.transaction(async (tx) => {
      const userId = await ownerOf(tx, workspaceId)
      if (!userId) return
      for (const assignee of occasion.assignees) {
        if (!assignee) throw new RunStopped('failed', 'no_owner')
        await assertMember(tx, workspaceId, assignee)
      }
      const [first] = await tx
        .insert(automationRun)
        .values({ ...row, status: 'success' })
        // A failure does not use up the run: once its cause is put right, the rule does it.
        .onConflictDoUpdate({
          target: [automationRun.workspaceId, automationRun.key],
          set: { id: sql`uuidv7()`, status: 'success', reason: null, subject, createdAt: sql`now()` },
          setWhere: eq(automationRun.status, 'failed'),
        })
        .returning({ id: automationRun.id })
      if (!first) return
      // The services open their own transactions, which inside this one become savepoints. No `jobs`, so
      // that what a rule does sets off no other rule.
      await occasion.act({ db: tx as unknown as Db, workspaceId, userId, role: 'owner', automation: rule.name })
    })
  } catch (error) {
    const stop = stopOf(error)
    if (!stop) throw error
    await log(stop.status, stop.reason)
  }
}

const enabled = and(eq(automationRule.enabled, true), isNull(automationRule.deletedAt))

/** Which of these have been run, and which only tried. */
export async function pastRuns(db: Db, workspaceId: string, keys: string[]) {
  if (keys.length === 0) return { done: new Set<string>(), failed: new Set<string>() }
  const rows = await db
    .select({ key: automationRun.key, failed: sql<boolean>`not ${ne(automationRun.status, 'failed')}` })
    .from(automationRun)
    .where(and(eq(automationRun.workspaceId, workspaceId), inArray(automationRun.key, keys)))
  return {
    done: new Set(rows.filter((r) => !r.failed).map((r) => r.key)),
    failed: new Set(rows.filter((r) => r.failed).map((r) => r.key)),
  }
}

export async function runEvent(db: Db, messaging: Messaging, event: DomainEvent) {
  const trigger = event.type === 'deal.won' ? 'deal_won' : 'telegram_lead'
  const rules = await db
    .select()
    .from(automationRule)
    .where(
      and(
        eq(automationRule.workspaceId, event.workspaceId),
        enabled,
        sql`${automationRule.definition} ->> 'trigger' = ${trigger}`,
      ),
    )
    .orderBy(automationRule.id)
  for (const rule of rules) {
    const occasion = event.type === 'deal.won' ? await dealWon(db, rule, event) : await telegramLead(db, rule, event)
    if (occasion) await run(db, rule, occasion)
    // The chat may have been linked by what was just done, which open screens hear only after it is saved.
    if (event.type === 'lead.new') {
      messaging.events.publish(event.workspaceId, { type: 'conversation', id: event.conversationId })
    }
  }
}

/** The rules that are about time passing, in every workspace. */
export async function runScheduled(db: Db) {
  const rules = await db
    .select()
    .from(automationRule)
    .where(and(enabled, sql`${automationRule.definition} ->> 'trigger' = 'deal_idle'`))
    .orderBy(automationRule.id)
  for (const rule of rules) {
    try {
      for (const occasion of await dealIdle(db, rule)) await run(db, rule, occasion)
    } catch (error) {
      // One workspace's trouble must not stop the others.
      console.error(`Automation rule ${rule.id}:`, error instanceof Error ? error.message : error)
    }
  }
}
