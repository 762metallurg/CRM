import type { RuleTrigger } from '@nytka/shared'
import { useTranslation } from 'react-i18next'
import { type Draft, emptyDraft, newAction } from './draft.ts'

/** A rule to start from, named and filled in the user's language. */
export function useTemplate() {
  const { t } = useTranslation()
  return (trigger: RuleTrigger, firstStageId = ''): Draft => {
    if (trigger === 'telegram_lead') {
      return emptyDraft(trigger, t('automation.templates.lead'), [
        newAction('create_contact'),
        { ...newAction('create_deal'), stageId: firstStageId },
        newAction('create_task', t('automation.templates.leadTask')),
      ])
    }
    const key = trigger === 'deal_won' ? 'won' : 'idle'
    return emptyDraft(trigger, t(`automation.templates.${key}`), [
      newAction('create_task', t(`automation.templates.${key}Task`)),
    ])
  }
}
