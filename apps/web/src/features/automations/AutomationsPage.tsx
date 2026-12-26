import type { RuleDefinition, RuleTrigger } from '@nytka/shared'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { LoadError } from '../../components/LoadError.tsx'
import { EmptyState, PageTitle } from '../../components/Page.tsx'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { useIsOwner } from '../../lib/role.ts'
import { useDocumentTitle } from '../../lib/title.ts'
import { trpc } from '../../lib/trpc.ts'
import { type Rule, useStages, useSwitchRule } from './data.ts'
import type { Draft } from './draft.ts'
import { RuleEditor } from './RuleEditor.tsx'
import { RunLog } from './RunLog.tsx'
import { useTemplate } from './useDefaults.ts'

const route = getRouteApi('/_app/automations')

export function AutomationsPage() {
  const { t } = useTranslation()
  useDocumentTitle(t('nav.automations'))
  const { rule: selected } = route.useSearch()
  const navigate = route.useNavigate()
  const owner = useIsOwner()
  const rules = useQuery(trpc.automation.list.queryOptions())
  const { stages } = useStages()
  const template = useTemplate()
  const [start, setStart] = useState<Draft>()

  const select = (id: string | undefined) => void navigate({ search: (s) => ({ ...s, rule: id }) })
  const startFrom = (trigger: RuleTrigger) => {
    setStart(template(trigger, stages[0]?.id))
    select('new')
  }

  const current = rules.data?.find((r) => r.id === selected)
  const adding = selected === 'new' && owner
  const open = adding || !!current

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <PageTitle>{t('nav.automations')}</PageTitle>
        {owner && <Button onClick={() => startFrom('deal_idle')}>{t('automation.add')}</Button>}
      </div>

      {rules.isError && (
        <LoadError
          message={t('automation.loadFailed')}
          retry={t('automation.retry')}
          onRetry={() => void rules.refetch()}
        />
      )}
      {rules.isPending && (
        <p role="status" className="mt-4 text-sm text-muted">
          {t('app.loading')}
        </p>
      )}

      {rules.data?.length === 0 && !open && (
        <EmptyState
          title={t('automation.emptyTitle')}
          body={owner ? t('automation.emptyBody') : t('automation.emptyMember')}
        >
          {owner &&
            (
              [
                ['deal_idle', 'idle'],
                ['telegram_lead', 'lead'],
                ['deal_won', 'won'],
              ] as const
            ).map(([trigger, key]) => (
              <Button key={key} variant="outline" onClick={() => startFrom(trigger)}>
                {t(`automation.templates.${key}`)}
              </Button>
            ))}
        </EmptyState>
      )}

      {rules.data && (rules.data.length > 0 || open) && (
        // Three columns on a wide screen. Narrower, the editor takes the place of the list while it is open.
        <div className="mt-6 grid items-start gap-4 xl:grid-cols-[18rem_minmax(0,1fr)_18rem]">
          <div className={cn(open && 'max-xl:hidden')}>
            <ul aria-label={t('automation.rules')} className="flex flex-col gap-2">
              {rules.data.map((rule) => (
                <RuleCard
                  key={rule.id}
                  rule={rule}
                  owner={owner}
                  selected={rule.id === current?.id}
                  onSelect={() => select(rule.id)}
                />
              ))}
            </ul>
          </div>
          {open ? (
            <RuleEditor
              key={current?.id ?? 'new'}
              rule={current}
              start={start}
              owner={owner}
              onClose={() => select(undefined)}
              onSaved={select}
              onRestored={select}
            />
          ) : (
            <p className="text-sm text-muted max-xl:hidden">{t('automation.choose')}</p>
          )}
          <div className={cn(open && 'max-xl:mt-4')}>
            <RunLog />
          </div>
        </div>
      )}
    </>
  )
}

function useSummary() {
  const { t } = useTranslation()
  return (definition: RuleDefinition) => {
    const actions = [...new Set(definition.actions.map((a) => t(`automation.actions.${a.type}`)))]
      .join(', ')
      .toLocaleLowerCase()
    if (definition.trigger === 'deal_idle') return t('automation.summary.idle', { count: definition.days, actions })
    return t(definition.trigger === 'deal_won' ? 'automation.summary.won' : 'automation.summary.lead', { actions })
  }
}

function RuleCard({
  rule,
  owner,
  selected,
  onSelect,
}: {
  rule: Rule
  owner: boolean
  selected: boolean
  onSelect: () => void
}) {
  const { t } = useTranslation()
  const summary = useSummary()
  const toggle = useSwitchRule()

  return (
    <li
      className={cn(
        'flex items-start gap-3 rounded-xl border p-4',
        selected ? 'border-accent bg-accent-soft' : 'border-line bg-surface',
      )}
    >
      <button
        type="button"
        aria-current={selected || undefined}
        className="min-w-0 flex-1 text-left"
        onClick={onSelect}
      >
        <span className="block font-medium break-words">{rule.name}</span>
        <span className="block text-xs text-muted">{summary(rule.definition)}</span>
        <span className="block text-xs text-muted">{t(rule.enabled ? 'automation.on' : 'automation.off')}</span>
      </button>
      <input
        type="checkbox"
        role="switch"
        aria-label={t('automation.switch', { name: rule.name })}
        checked={rule.enabled}
        aria-checked={rule.enabled}
        disabled={!owner}
        onChange={(e) => toggle.mutate({ id: rule.id, enabled: e.target.checked })}
        className="relative h-6 w-10 shrink-0 cursor-pointer appearance-none rounded-full bg-control before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:bg-surface checked:bg-accent checked:before:translate-x-4 disabled:cursor-default disabled:opacity-60 motion-safe:before:transition-transform"
      />
    </li>
  )
}
