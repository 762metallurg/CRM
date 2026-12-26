// What the two deal triggers share: their actions are tasks about the deal.
import type { RuleAction } from '@nytka/shared'
import { createRuleTask, type TaskAction } from '../actions/create-task.ts'
import type { Occasion } from '../engine.ts'

export function dealTasks(
  actions: RuleAction[],
  deal: { id: string; ownerId: string | null },
): Pick<Occasion, 'assignees' | 'act'> {
  const tasks = actions
    .filter((a): a is TaskAction => a.type === 'create_task')
    .map((action) => ({ action, assignee: action.assignee === 'owner' ? deal.ownerId : action.assignee }))
  return {
    assignees: tasks.map((t) => t.assignee),
    async act(ctx) {
      for (const { action, assignee } of tasks) {
        if (assignee) await createRuleTask(ctx, action, assignee, { dealId: deal.id })
      }
    },
  }
}
