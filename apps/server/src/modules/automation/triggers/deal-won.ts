import type { Db } from '../../../platform/db.ts'
import type { DomainEvent } from '../../../platform/jobs.ts'
import { dealFacts } from '../../deals/index.ts'
import type { Occasion, Rule } from '../engine.ts'
import { dealTasks } from './deal-rules.ts'

export async function dealWon(
  db: Db,
  rule: Rule,
  event: Extract<DomainEvent, { type: 'deal.won' }>,
): Promise<Occasion | null> {
  const { definition } = rule
  if (definition.trigger !== 'deal_won') return null
  const deal = await dealFacts(db, rule.workspaceId, event.dealId)
  // Reopened or deleted since: the win was taken back.
  if (deal?.status !== 'won') return null
  const { stageIds, minAmount } = definition.conditions
  const skip =
    stageIds?.length && !stageIds.includes(deal.stageId)
      ? 'stage_mismatch'
      : minAmount && (deal.currency !== minAmount.currency || deal.amount < minAmount.amount)
        ? 'amount_below'
        : undefined
  const key = `won:${rule.id}:${deal.id}`
  return {
    // A skip does not use up the deal's one run: it may be won again with what was missing.
    key: skip ? `${key}:${event.closedAt}` : key,
    subject: deal.title,
    dealId: deal.id,
    skip,
    ...dealTasks(definition.actions, deal),
  }
}
