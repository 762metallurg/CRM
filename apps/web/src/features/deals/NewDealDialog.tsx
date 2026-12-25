import { type Currency, currencies, maxDealAmount } from '@nytka/shared/constants'
import { useMutation, useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { FormDialog } from '../../components/FormDialog.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Field } from '../../components/ui/field.tsx'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { parseMoney } from '../../lib/money.ts'
import { trpc } from '../../lib/trpc.ts'
import { ContactPicker } from './ContactPicker.tsx'
import { usePipelines } from './data.ts'

export interface NewDealDefaults {
  /** The stage to start in; otherwise the first one of `pipelineId`, or of the first pipeline. */
  stageId?: string
  pipelineId?: string
  company?: { id: string; name: string }
  contact?: { id: string; name: string }
}

interface Props extends NewDealDefaults {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Where the confirmation goes, when the dialog is opened from the record panel. */
  toasterId?: string
}

const selectClass = 'min-h-10 min-w-0 rounded-lg border border-control bg-surface px-2 text-sm'

/** A short form for a new deal. Self-contained: any screen can open it. */
export function NewDealDialog(props: Props) {
  const { t } = useTranslation()
  const id = useId()
  // A panel holds this dialog closed: only opening it may create the first pipeline.
  const { pipelines } = usePipelines(props.open)
  const blank = () => ({
    title: '',
    amount: '',
    currency: 'UAH' as Currency,
    stageId: '',
    company: props.company?.name ?? '',
    contacts: props.contact ? [props.contact] : [],
  })
  // Lives here rather than in the form, so closing the dialog does not lose what was typed.
  const [draft, setDraft] = useState(blank)
  const [submitted, setSubmitted] = useState(false)
  const create = useMutation(trpc.deals.create.mutationOptions())

  // What the opener knows fills the fields still empty, each time the dialog opens.
  const { open, company, contact, stageId } = props
  const [wasOpen, setWasOpen] = useState(false)
  if (open !== wasOpen) {
    setWasOpen(open)
    // A stage kept from last time must not put the deal into another pipeline than the one now on screen.
    const here = pipelines?.find((p) => p.id === props.pipelineId)
    if (open)
      setDraft((d) => ({
        ...d,
        stageId: stageId ?? (here && !here.stages.some((s) => s.id === d.stageId) ? '' : d.stageId),
        company: d.company || company?.name || '',
        contacts: d.contacts.length || !contact ? d.contacts : [contact],
      }))
  }

  const companyQuery = draft.company.trim()
  const companies = useQuery(
    trpc.companies.list.queryOptions({ q: companyQuery, limit: 8 }, { enabled: open && companyQuery.length > 0 }),
  )

  const stages = pipelines?.flatMap((p) => p.stages) ?? []
  const home = pipelines?.find((p) => p.id === props.pipelineId) ?? pipelines?.[0]
  const stage = stages.find((s) => s.id === draft.stageId) ?? home?.stages[0]

  const amount = draft.amount.trim() ? parseMoney(draft.amount) : 0
  const titleError = submitted && !draft.title.trim() ? t('deals.form.titleRequired') : undefined
  const amountError =
    submitted && (amount === null || amount > maxDealAmount) ? t('deals.form.amountInvalid') : undefined

  function discard() {
    setDraft(blank())
    setSubmitted(false)
    create.reset()
  }

  function submit() {
    setSubmitted(true)
    const title = draft.title.trim()
    if (!title || amount === null || amount > maxDealAmount || !stage) return
    const typed = draft.company.trim()
    const known = props.company && typed === props.company.name ? props.company.id : undefined
    create.mutate(
      {
        title,
        stageId: stage.id,
        amount,
        currency: draft.currency,
        companyId: known,
        companyName: known ? undefined : typed || undefined,
        contactIds: draft.contacts.map((c) => c.id),
      },
      {
        onSuccess() {
          discard()
          props.onOpenChange(false)
          toast.success(t('deals.form.created', { name: title }), { toasterId: props.toasterId })
          void invalidateRecords()
        },
      },
    )
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={props.onOpenChange}
      title={t('deals.addTitle')}
      submit={t('deals.form.save')}
      cancel={t('deals.form.cancel')}
      close={t('deals.form.close')}
      onCancel={() => {
        discard()
        props.onOpenChange(false)
      }}
      onSubmit={submit}
      busy={create.isPending || !stage}
      error={titleError || amountError ? t('deals.form.invalid') : create.isError ? t('deals.form.failed') : undefined}
    >
      <Field
        label={t('deals.form.title')}
        value={draft.title}
        error={titleError}
        required
        maxLength={200}
        autoComplete="off"
        onChange={(event) => setDraft((d) => ({ ...d, title: event.target.value }))}
      />
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <Field
            label={t('deals.form.amount')}
            value={draft.amount}
            error={amountError}
            inputMode="decimal"
            maxLength={20}
            autoComplete="off"
            onChange={(event) => setDraft((d) => ({ ...d, amount: event.target.value }))}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <label htmlFor={`${id}-currency`} className="text-sm font-medium">
            {t('deals.form.currency')}
          </label>
          <select
            id={`${id}-currency`}
            className={selectClass}
            value={draft.currency}
            onChange={(event) => setDraft((d) => ({ ...d, currency: event.target.value as Currency }))}
          >
            {currencies.map((currency) => (
              <option key={currency}>{currency}</option>
            ))}
          </select>
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-stage`} className="text-sm font-medium">
          {t('deals.form.stage')}
        </label>
        <select
          id={`${id}-stage`}
          className={selectClass}
          value={stage?.id ?? ''}
          onChange={(event) => setDraft((d) => ({ ...d, stageId: event.target.value }))}
        >
          {pipelines?.map((pipeline) => {
            const options = pipeline.stages.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))
            return pipelines.length > 1 ? (
              <optgroup key={pipeline.id} label={pipeline.name}>
                {options}
              </optgroup>
            ) : (
              options
            )
          })}
        </select>
      </div>
      <Field
        label={t('deals.form.company')}
        hint={t('deals.form.companyHint')}
        value={draft.company}
        list={`${id}-companies`}
        maxLength={200}
        autoComplete="off"
        onChange={(event) => setDraft((d) => ({ ...d, company: event.target.value }))}
      />
      <datalist id={`${id}-companies`}>
        {companies.data?.items.map((c) => (
          <option key={c.id} value={c.name} />
        ))}
      </datalist>
      <ContactPicker
        label={t('deals.form.contact')}
        hint={t('deals.form.contactHint')}
        exclude={draft.contacts.map((c) => c.id)}
        onPick={(picked) => setDraft((d) => ({ ...d, contacts: [...d.contacts, picked] }))}
      />
      {draft.contacts.length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {draft.contacts.map((c) => (
            <li key={c.id} className="flex items-center gap-1 rounded-lg border border-line pl-3 text-sm">
              {c.name}
              <Button
                variant="ghost"
                size="icon"
                className="size-8"
                aria-label={t('deals.contactPicker.remove', { name: c.name })}
                onClick={() => setDraft((d) => ({ ...d, contacts: d.contacts.filter((x) => x.id !== c.id) }))}
              >
                <X size={14} aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </FormDialog>
  )
}
