import type { RuleTrigger } from '@nytka/shared'
import { currencies, maxRuleActions } from '@nytka/shared/constants'
import { useMutation, useQuery } from '@tanstack/react-query'
import { TRPCClientError } from '@trpc/client'
import { ChevronLeft, TriangleAlert, X } from 'lucide-react'
import { type FormEvent, type ReactNode, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button.tsx'
import { undoToast } from '../../components/undo-toast.ts'
import { useMounted } from '../../lib/mounted.ts'
import { trpc } from '../../lib/trpc.ts'
import { invalidateRules, type Rule, useStages } from './data.ts'
import { type ActionDraft, type Draft, draftOf, type Errors, newAction, readDraft } from './draft.ts'
import { useTemplate } from './useDefaults.ts'

const control =
  'min-h-10 w-full min-w-0 rounded-lg border border-control bg-surface px-3 text-sm aria-invalid:border-danger disabled:opacity-70'
const triggers: RuleTrigger[] = ['deal_idle', 'deal_won', 'telegram_lead']

interface Props {
  /** The saved rule being edited; a new one when absent. */
  rule?: Rule
  /** What a new rule starts as. */
  start?: Draft
  owner: boolean
  onClose: () => void
  onSaved: (id: string) => void
  /** Undo of a delete selects the rule again. */
  onRestored: (id: string) => void
}

export function RuleEditor({ rule, start, owner, onClose, onSaved, onRestored }: Props) {
  const { t } = useTranslation()
  const template = useTemplate()
  const { stages, loaded: stagesLoaded } = useStages()
  const memberList = useQuery(trpc.identity.members.queryOptions())
  const members = memberList.data ?? []
  // What the rule names and is no longer there is shown as such, or the rule would look right and never work.
  const goneStage = (id: string) => !!id && stagesLoaded && !stages.some((s) => s.id === id)
  const goneMember = (id: string) => id !== 'owner' && memberList.isSuccess && !members.some((m) => m.id === id)
  const saved = () => (rule ? draftOf(rule.name, rule.definition) : (start ?? template('deal_idle')))
  const [draft, setDraft] = useState<Draft>(saved)
  const [errors, setErrors] = useState<Errors>({})
  const create = useMutation(trpc.automation.create.mutationOptions())
  const update = useMutation(trpc.automation.update.mutationOptions())
  const remove = useMutation(trpc.automation.delete.mutationOptions())
  const restore = useMutation(trpc.automation.restore.mutationOptions())
  const mounted = useMounted()
  const [failure, setFailure] = useState<string>()
  const busy = create.isPending || update.isPending || remove.isPending

  const set = (changes: Partial<Draft>) => setDraft((d) => ({ ...d, ...changes }))
  const setAction = (key: string, changes: Partial<ActionDraft>) =>
    setDraft((d) => ({ ...d, actions: d.actions.map((a) => (a.key === key ? { ...a, ...changes } : a)) }))

  function setTrigger(trigger: RuleTrigger) {
    // Actions of one kind of trigger mean nothing to another, except that deal rules share theirs.
    const keep = trigger !== 'telegram_lead' && draft.trigger !== 'telegram_lead'
    const next = template(trigger, stages[0]?.id)
    const renamed = draft.name !== template(draft.trigger).name
    set({ trigger, name: renamed ? draft.name : next.name, actions: keep ? draft.actions : next.actions })
    setErrors({})
  }

  const errorText = (key: string) => (errors[key] ? t(`automation.errors.${errors[key]}`) : undefined)

  function failed(error: unknown) {
    const code = error instanceof TRPCClientError ? error.message : ''
    const known = (['TOO_MANY_RULES', 'UNKNOWN_OWNER'] as const).find((key) => key === code)
    setFailure(known ? t(`automation.errors.${known}`) : t('automation.saveFailed'))
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy) return
    const { errors, definition, name } = readDraft(draft)
    setErrors(errors)
    setFailure(undefined)
    if (!definition) return
    try {
      const id = rule
        ? await update.mutateAsync({ id: rule.id, name, definition }).then(() => rule.id)
        : (await create.mutateAsync({ name, definition })).id
      await invalidateRules()
      toast.success(t('automation.saved'))
      if (mounted.current) onSaved(id)
    } catch (error) {
      failed(error)
    }
  }

  async function deleteRule({ id, name }: Rule) {
    try {
      await remove.mutateAsync({ id })
    } catch (error) {
      return failed(error)
    }
    onClose()
    await invalidateRules()
    undoToast(t('automation.deleted', { name }), {
      undo: t('automation.undo'),
      failed: t('automation.restoreFailed'),
      run: async () => {
        await restore.mutateAsync({ id })
        await invalidateRules()
        onRestored(id)
      },
    })
  }

  return (
    <form noValidate onSubmit={submit} className="flex min-w-0 flex-col gap-3">
      <Button variant="ghost" size="sm" className="self-start xl:hidden" onClick={onClose}>
        <ChevronLeft size={16} aria-hidden />
        {t('automation.back')}
      </Button>
      {!owner && <p className="text-sm text-muted">{t('automation.readOnly')}</p>}
      {/* Disables everything inside for members, who may look but not change. */}
      <fieldset disabled={!owner} className="flex min-w-0 flex-col gap-3">
        <Labelled label={t('automation.name')} error={errorText('name')}>
          {(props) => (
            <input {...props} value={draft.name} maxLength={100} onChange={(e) => set({ name: e.target.value })} />
          )}
        </Labelled>

        <Block title={t('automation.when')} hint={t('automation.whenHint')}>
          <Labelled label={t('automation.trigger')}>
            {(props) => (
              <select {...props} value={draft.trigger} onChange={(e) => setTrigger(e.target.value as RuleTrigger)}>
                {triggers.map((trigger) => (
                  <option key={trigger} value={trigger}>
                    {t(`automation.triggers.${trigger}`)}
                  </option>
                ))}
              </select>
            )}
          </Labelled>
          {draft.trigger === 'deal_idle' && (
            <Labelled label={t('automation.days')} hint={t('automation.daysHint')} error={errorText('days')}>
              {(props) => (
                <input
                  {...props}
                  inputMode="numeric"
                  value={draft.days}
                  onChange={(e) => set({ days: e.target.value })}
                />
              )}
            </Labelled>
          )}
        </Block>

        {draft.trigger !== 'telegram_lead' && (
          <Block title={t('automation.if')} hint={t('automation.ifHint')}>
            <fieldset className="flex flex-col gap-1">
              <legend className="mb-1 text-sm font-medium">{t('automation.stages')}</legend>
              <div className="flex flex-wrap gap-x-4">
                {[
                  ...stages,
                  ...draft.stageIds.filter(goneStage).map((id) => ({ id, name: t('automation.deletedStage') })),
                ].map((stage) => (
                  <label key={stage.id} className="flex min-h-8 items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      className="size-4 accent-accent"
                      checked={draft.stageIds.includes(stage.id)}
                      onChange={(e) =>
                        set({
                          stageIds: e.target.checked
                            ? [...draft.stageIds, stage.id]
                            : draft.stageIds.filter((id) => id !== stage.id),
                        })
                      }
                    />
                    {stage.name}
                  </label>
                ))}
              </div>
              <p className="text-xs text-muted">{t('automation.anyStage')}</p>
            </fieldset>
            <div className="flex gap-2">
              <div className="min-w-0 flex-1">
                <Labelled
                  label={t('automation.minAmount')}
                  hint={t('automation.minAmountHint')}
                  error={errorText('amount')}
                >
                  {(props) => (
                    <input
                      {...props}
                      inputMode="decimal"
                      value={draft.minAmount}
                      onChange={(e) => set({ minAmount: e.target.value })}
                    />
                  )}
                </Labelled>
              </div>
              <div className="w-28">
                <Labelled label={t('automation.currency')}>
                  {(props) => (
                    <select
                      {...props}
                      value={draft.currency}
                      onChange={(e) => set({ currency: e.target.value as Draft['currency'] })}
                    >
                      {currencies.map((currency) => (
                        <option key={currency}>{currency}</option>
                      ))}
                    </select>
                  )}
                </Labelled>
              </div>
            </div>
          </Block>
        )}

        <Block title={t('automation.thenTitle')} hint={t('automation.thenHint')}>
          {draft.trigger === 'telegram_lead' && <p className="text-xs text-muted">{t('automation.leadHint')}</p>}
          <ol className="flex flex-col gap-4">
            {draft.actions.map((action, index) => (
              <li key={action.key} aria-label={t('automation.actionNumber', { number: index + 1 })}>
                <div className="flex items-end gap-2">
                  <div className="min-w-0 flex-1">
                    <Labelled label={t('automation.action')}>
                      {(props) => (
                        <select
                          {...props}
                          value={action.type}
                          onChange={(e) => setAction(action.key, { type: e.target.value as ActionDraft['type'] })}
                        >
                          {(draft.trigger === 'telegram_lead'
                            ? (['create_contact', 'create_deal', 'create_task'] as const)
                            : (['create_task'] as const)
                          ).map((type) => (
                            <option key={type} value={type}>
                              {t(`automation.actions.${type}`)}
                            </option>
                          ))}
                        </select>
                      )}
                    </Labelled>
                  </div>
                  {owner && draft.actions.length > 1 && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="mb-0.5 shrink-0"
                      aria-label={t('automation.removeAction', { number: index + 1 })}
                      onClick={() => set({ actions: draft.actions.filter((a) => a.key !== action.key) })}
                    >
                      <X size={16} aria-hidden />
                    </Button>
                  )}
                </div>
                {action.type === 'create_task' && (
                  <div className="mt-2 grid gap-2 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <Labelled label={t('automation.taskTitle')} error={errorText(`${action.key}.title`)}>
                        {(props) => (
                          <input
                            {...props}
                            maxLength={200}
                            value={action.title}
                            onChange={(e) => setAction(action.key, { title: e.target.value })}
                          />
                        )}
                      </Labelled>
                    </div>
                    <Labelled label={t('automation.assignee')}>
                      {(props) => (
                        <select
                          {...props}
                          value={action.assignee}
                          onChange={(e) => setAction(action.key, { assignee: e.target.value })}
                        >
                          <option value="owner">
                            {t(
                              draft.trigger === 'telegram_lead' ? 'automation.workspaceOwner' : 'automation.dealOwner',
                            )}
                          </option>
                          {goneMember(action.assignee) && (
                            <option value={action.assignee}>{t('automation.formerMember')}</option>
                          )}
                          {members.map((member) => (
                            <option key={member.id} value={member.id}>
                              {member.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </Labelled>
                    <Labelled
                      label={t('automation.due')}
                      hint={t('automation.dueHint')}
                      error={errorText(`${action.key}.due`)}
                    >
                      {(props) => (
                        <input
                          {...props}
                          inputMode="numeric"
                          value={action.due}
                          onChange={(e) => setAction(action.key, { due: e.target.value })}
                        />
                      )}
                    </Labelled>
                  </div>
                )}
                {action.type === 'create_deal' && (
                  <div className="mt-2">
                    <Labelled
                      label={t('automation.stage')}
                      hint={stages.length === 0 ? t('automation.noStages') : undefined}
                      error={errorText(`${action.key}.stage`)}
                    >
                      {(props) => (
                        <select
                          {...props}
                          value={action.stageId}
                          onChange={(e) => setAction(action.key, { stageId: e.target.value })}
                        >
                          <option value="">{t('automation.chooseStage')}</option>
                          {goneStage(action.stageId) && (
                            <option value={action.stageId}>{t('automation.deletedStage')}</option>
                          )}
                          {stages.map((stage) => (
                            <option key={stage.id} value={stage.id}>
                              {stage.name}
                            </option>
                          ))}
                        </select>
                      )}
                    </Labelled>
                  </div>
                )}
              </li>
            ))}
          </ol>
          {errors.actions && (
            <p role="alert" className="text-xs text-danger">
              {errorText('actions')}
            </p>
          )}
          {owner && draft.actions.length < maxRuleActions && (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => set({ actions: [...draft.actions, newAction('create_task')] })}
            >
              {t('automation.addAction')}
            </Button>
          )}
        </Block>
      </fieldset>

      {failure && (
        <p role="alert" className="flex items-center gap-2 rounded-lg bg-danger/10 p-3 text-sm text-danger">
          <TriangleAlert size={16} aria-hidden className="shrink-0" />
          {failure}
        </p>
      )}
      {owner && (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {rule && (
            <Button
              variant="ghost"
              className="mr-auto max-sm:order-last max-sm:basis-full"
              disabled={busy}
              onClick={() => void deleteRule(rule)}
            >
              {t('automation.delete')}
            </Button>
          )}
          <Button
            variant="outline"
            onClick={() => {
              if (!rule) return onClose()
              setDraft(saved())
              setErrors({})
              setFailure(undefined)
            }}
          >
            {t('automation.cancel')}
          </Button>
          <Button type="submit" disabled={busy}>
            {t('automation.save')}
          </Button>
        </div>
      )}
    </form>
  )
}

function Block({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3 rounded-xl border border-line bg-surface p-4">
      <div className="flex flex-wrap items-baseline gap-2">
        <h2 id={id} className="font-semibold">
          {title}
        </h2>
        <p className="text-xs text-muted">{hint}</p>
      </div>
      {children}
    </section>
  )
}

interface ControlProps {
  id: string
  className: string
  'aria-invalid': true | undefined
  'aria-describedby': string | undefined
}

/** A label, its control, and what is wrong or worth knowing under it. */
function Labelled({
  label,
  hint,
  error,
  children,
}: {
  label: string
  hint?: string
  error?: string
  children: (props: ControlProps) => ReactNode
}) {
  const id = useId()
  const note = error ?? hint
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children({
        id,
        className: control,
        'aria-invalid': error ? true : undefined,
        'aria-describedby': note ? `${id}-note` : undefined,
      })}
      {note && (
        <p id={`${id}-note`} className={error ? 'text-xs text-danger' : 'text-xs text-muted'}>
          {note}
        </p>
      )}
    </div>
  )
}
