import type { Db } from '../../../platform/db.ts'
import { idleDeals } from '../../deals/index.ts'
import { type Occasion, pastRuns, type Rule } from '../engine.ts'
import { dealTasks } from './deal-rules.ts'

/** A rule switched on over a long-neglected pipeline catches up this many deals at a time. */
const perCheck = 100

export async function dealIdle(db: Db, rule: Rule): Promise<Occasion[]> {
  const { definition } = rule
  if (definition.trigger !== 'deal_idle') return []
  const deals = await idleDeals(db, rule.workspaceId, { days: definition.days, ...definition.conditions })
  // One run for each stretch of silence: activity starts a new one.
  const keyed = deals.map((deal) => ({ deal, key: `idle:${rule.id}:${deal.id}:${deal.since}` }))
  const past = await pastRuns(
    db,
    rule.workspaceId,
    keyed.map((k) => k.key),
  )
  return (
    keyed
      .filter((k) => !past.done.has(k.key))
      // Those that failed are tried again, but never at the expense of those not tried yet.
      .sort((a, b) => Number(past.failed.has(a.key)) - Number(past.failed.has(b.key)))
      .slice(0, perCheck)
      .map(({ deal, key }) => ({ key, subject: deal.title, dealId: deal.id, ...dealTasks(definition.actions, deal) }))
  )
}
