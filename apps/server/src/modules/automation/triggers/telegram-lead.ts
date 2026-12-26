import type { Db } from '../../../platform/db.ts'
import type { DomainEvent } from '../../../platform/jobs.ts'
import { createDeal } from '../../deals/index.ts'
import { ownerOf } from '../../identity/index.ts'
import { createContactFromChat, leadChat } from '../../messaging/index.ts'
import { createRuleTask } from '../actions/create-task.ts'
import { type Occasion, type Rule, RunStopped } from '../engine.ts'

export async function telegramLead(
  db: Db,
  rule: Rule,
  event: Extract<DomainEvent, { type: 'lead.new' }>,
): Promise<Occasion | null> {
  const { definition } = rule
  if (definition.trigger !== 'telegram_lead') return null
  const chat = await leadChat(db, rule.workspaceId, event.conversationId)
  const ownerId = await ownerOf(db, rule.workspaceId)
  if (!chat || !ownerId) return null
  const { actions } = definition
  const makesContact = actions.some((a) => a.type === 'create_contact')
  const assignees = actions.flatMap((a) =>
    a.type === 'create_task' ? [a.assignee === 'owner' ? ownerId : a.assignee] : [],
  )
  return {
    key: `lead:${rule.id}:${chat.id}`,
    subject: chat.name,
    conversationId: chat.id,
    // Somebody, or another rule, was quicker: there would be a second contact for one person.
    skip: chat.contactId && makesContact ? 'already_linked' : undefined,
    assignees,
    async act(ctx) {
      // Again, now under a lock: somebody may have made the contact since.
      const now = await leadChat(ctx.db, rule.workspaceId, chat.id, true)
      if (now?.contactId && makesContact) throw new RunStopped('skipped', 'already_linked')
      const name = chat.name.trim().slice(0, 200) || 'Telegram'
      // The contact first, whatever the order in the rule: the deal and the tasks are about it.
      const created = makesContact
        ? await createContactFromChat(ctx, null, { conversationId: chat.id, name })
        : undefined
      const contactId = created?.id ?? now?.contactId ?? undefined
      let dealId: string | undefined
      for (const action of actions) {
        if (action.type !== 'create_deal' || !contactId) continue
        const input = { title: name, stageId: action.stageId, contactIds: [contactId], ownerId }
        dealId = (await createDeal(ctx, { ...input, amount: 0, currency: 'UAH' })).id
      }
      for (const action of actions) {
        if (action.type !== 'create_task') continue
        const assignee = action.assignee === 'owner' ? ownerId : action.assignee
        await createRuleTask(ctx, action, assignee, { contactId, dealId })
      }
    },
  }
}
