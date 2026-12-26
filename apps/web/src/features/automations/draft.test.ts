import { ruleDefinitionSchema } from '@nytka/shared'
import { describe, expect, it } from 'vitest'
import { draftOf, emptyDraft, newAction, readDraft } from './draft.ts'

describe('a rule draft', () => {
  it('becomes what the server accepts, and reads back the same', () => {
    const draft = emptyDraft('deal_idle', ' Угода без руху ', [newAction('create_task', ' Подзвонити ')])
    draft.minAmount = '20 000'
    const { errors, definition, name } = readDraft(draft)
    expect(errors).toEqual({})
    expect(name).toBe('Угода без руху')
    expect(definition && ruleDefinitionSchema.parse(definition)).toEqual({
      trigger: 'deal_idle',
      days: 7,
      conditions: { minAmount: { amount: 2_000_000, currency: 'UAH' } },
      actions: [{ type: 'create_task', title: 'Подзвонити', assignee: 'owner', dueInDays: 0 }],
    })
    if (!definition) throw new Error('no definition')
    expect(readDraft(draftOf(name, definition)).definition).toEqual(definition)
  })

  it('says which fields are wrong', () => {
    const task = newAction('create_task')
    const deal = newAction('create_deal')
    const draft = emptyDraft('telegram_lead', '', [task, deal])
    expect(readDraft(draft).errors).toEqual({
      name: 'name',
      actions: 'actions',
      [`${task.key}.title`]: 'title',
      [`${deal.key}.stage`]: 'stage',
    })
  })
})
