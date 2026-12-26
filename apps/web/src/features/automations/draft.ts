// What the editor holds: text as typed, which becomes a rule only when all of it makes sense.
import type { Currency, RuleDefinition, RuleTrigger } from '@nytka/shared'
import { maxDealAmount, maxIdleDays, maxTaskDelayDays } from '@nytka/shared/constants'
import { parseMoney } from '../../lib/money.ts'

export interface ActionDraft {
  /** Only to keep fields with their row while rows come and go. */
  key: string
  type: 'create_task' | 'create_contact' | 'create_deal'
  title: string
  assignee: string
  due: string
  stageId: string
}

export interface Draft {
  name: string
  trigger: RuleTrigger
  days: string
  stageIds: string[]
  minAmount: string
  currency: Currency
  actions: ActionDraft[]
}

export const newAction = (type: ActionDraft['type'], title = ''): ActionDraft => ({
  key: crypto.randomUUID(),
  type,
  title,
  assignee: 'owner',
  due: '0',
  stageId: '',
})

export const emptyDraft = (trigger: RuleTrigger, name: string, actions: ActionDraft[]): Draft => ({
  name,
  trigger,
  days: '7',
  stageIds: [],
  minAmount: '',
  currency: 'UAH',
  actions,
})

export function draftOf(name: string, definition: RuleDefinition): Draft {
  const conditions = 'conditions' in definition ? definition.conditions : {}
  const { minAmount } = conditions
  return {
    name,
    trigger: definition.trigger,
    days: definition.trigger === 'deal_idle' ? String(definition.days) : '7',
    stageIds: conditions.stageIds ?? [],
    minAmount: minAmount ? String(minAmount.amount / 100) : '',
    currency: minAmount?.currency ?? 'UAH',
    actions: definition.actions.map((a) => ({
      ...newAction(a.type),
      ...(a.type === 'create_task' && { title: a.title, assignee: a.assignee, due: String(a.dueInDays) }),
      ...(a.type === 'create_deal' && { stageId: a.stageId }),
    })),
  }
}

/** Keys are `name`, `days`, `amount`, `actions`, or `<action key>.title`, `.due` and `.stage`. */
export type Errors = Record<string, 'name' | 'days' | 'amount' | 'title' | 'due' | 'stage' | 'actions'>

const whole = (text: string, from: number, to: number) => {
  const value = /^\d+$/.test(text.trim()) ? Number(text) : Number.NaN
  return value >= from && value <= to ? value : null
}

export function readDraft(draft: Draft): { errors: Errors; definition?: RuleDefinition; name: string } {
  const errors: Errors = {}
  const name = draft.name.trim()
  if (!name) errors.name = 'name'

  const actions = draft.actions.map((a) => {
    if (a.type === 'create_contact') return { type: a.type }
    if (a.type === 'create_deal') {
      if (!a.stageId) errors[`${a.key}.stage`] = 'stage'
      return { type: a.type, stageId: a.stageId }
    }
    const title = a.title.trim()
    const dueInDays = whole(a.due, 0, maxTaskDelayDays)
    if (!title) errors[`${a.key}.title`] = 'title'
    if (dueInDays === null) errors[`${a.key}.due`] = 'due'
    return { type: a.type, title, assignee: a.assignee, dueInDays: dueInDays ?? 0 }
  })

  const count = (type: ActionDraft['type']) => draft.actions.filter((a) => a.type === type).length
  if (count('create_contact') > 1 || count('create_deal') > count('create_contact')) errors.actions = 'actions'

  const days = whole(draft.days, 1, maxIdleDays)
  if (draft.trigger === 'deal_idle' && days === null) errors.days = 'days'
  const amount = draft.minAmount.trim() ? parseMoney(draft.minAmount) : undefined
  if (draft.trigger !== 'telegram_lead' && (amount === null || (amount ?? 0) > maxDealAmount)) errors.amount = 'amount'

  if (Object.keys(errors).length) return { errors, name }
  const conditions = {
    ...(draft.stageIds.length && { stageIds: draft.stageIds }),
    ...(amount != null && { minAmount: { amount, currency: draft.currency } }),
  }
  const definition =
    draft.trigger === 'telegram_lead'
      ? { trigger: draft.trigger, actions }
      : { trigger: draft.trigger, conditions, actions, ...(draft.trigger === 'deal_idle' && { days }) }
  return { errors, name, definition: definition as RuleDefinition }
}
