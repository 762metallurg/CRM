import type { Db } from '../../../platform/db.ts'
import { idleDeals } from '../../deals/index.ts'
import { alreadyRun, type Occasion, type Rule } from '../engine.ts'
import { dealTasks } from './deal-rules.ts'

/** A rule switched on over a long-neglected pipeline catches up this many deals at a time. */
const perCheck = 100

export async function dealIdle(db: Db, rule: Rule): Promise<Occasion[]> {
  const { definition } = rule
  if (definition.trigger !== 'deal_idle') return []
  const deals = await idleDeals(db, rule.workspaceId, { days: definition.days, ...definition.conditions })
  // One run for each stretch of silence: activity starts a new one.
  const keyed = deals.map((deal) => ({ deal, key: `idle:${rule.id}:${deal.id}:${deal.since}` }))
  const done = await alreadyRun(
    db,
    rule.workspaceId,
    keyed.map((k) => k.key),
  )
  return keyed
    .filter((k) => !done.has(k.key))
    .slice(0, perCheck)
    .map(({ deal, key }) => ({ key, subject: deal.title, dealId: deal.id, ...dealTasks(definition.actions, deal) }))
}
