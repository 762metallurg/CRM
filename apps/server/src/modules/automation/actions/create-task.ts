import type { RuleAction } from '@nytka/shared'
import { timeZone } from '@nytka/shared'
import type { ServiceContext } from '../../../platform/context.ts'
import { createTask } from '../../tasks/index.ts'

export type TaskAction = Extract<RuleAction, { type: 'create_task' }>

const dayThere = new Intl.DateTimeFormat('en-CA', { timeZone })

/** The calendar day this many days from now, where the user is. */
function dayFromNow(days: number) {
  const day = new Date(`${dayThere.format()}T00:00:00Z`)
  day.setUTCDate(day.getUTCDate() + days)
  return day.toISOString().slice(0, 10)
}

export const createRuleTask = (
  ctx: ServiceContext,
  action: TaskAction,
  assigneeId: string,
  about: { dealId?: string; contactId?: string },
) =>
  createTask(ctx, {
    title: action.title,
    assigneeId,
    due: { on: dayFromNow(action.dueInDays), at: null },
    ...about,
  })
