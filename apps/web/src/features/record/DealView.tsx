import {
  type Currency,
  currencies,
  isDayInRange,
  type Locale,
  maxDay,
  maxDealAmount,
  minDay,
} from '@nytka/shared/constants'
import { useMutation, usePrefetchInfiniteQuery, useQuery } from '@tanstack/react-query'
import { ArrowUpRight, RotateCcw, Trophy, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button.tsx'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { formatMoney, moneyInput, parseMoney } from '../../lib/money.ts'
import { useMounted } from '../../lib/mounted.ts'
import { optimistic } from '../../lib/optimistic.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { toasterId } from '../../lib/toaster.ts'
import { queryClient, trpc } from '../../lib/trpc.ts'
import { useDealActions } from '../deals/actions.ts'
import { ContactPicker } from '../deals/ContactPicker.tsx'
import { type Deal, usePipelines } from '../deals/data.ts'
import { LostDialog } from '../deals/LostDialog.tsx'
import { StageBadge } from '../deals/StageBadge.tsx'
import { RecordTasks } from '../tasks/RecordTasks.tsx'
import { Composer } from './Composer.tsx'
import { isNotFound, type Member, retryUnlessNotFound, undoDuration } from './data.ts'
import { Frame, Unavailable } from './Frame.tsx'
import { Fact, OwnerField, Section } from './fields.tsx'
import { InlineText, inputClass } from './InlineText.tsx'
import { Timeline, timelineOptions } from './Timeline.tsx'
import { useDeleteRecord } from './useDelete.ts'

interface Changes {
  title?: string
  amount?: number
  currency?: Currency
  ownerId?: string | null
  expectedCloseOn?: string | null
  companyName?: string | null
}

export function DealView({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language as Locale
  const record = { dealId: id }
  const query = useQuery({ ...trpc.deals.get.queryOptions({ id }), retry: retryUnlessNotFound })
  const members = useQuery(trpc.identity.members.queryOptions()).data ?? []
  usePrefetchInfiniteQuery(timelineOptions(record))
  const deleteRecord = useDeleteRecord(record, onClose)
  const mounted = useMounted()

  const update = useMutation({
    ...trpc.deals.update.mutationOptions(
      optimistic<Deal, Changes>(trpc.deals.get.queryKey({ id }), (deal, { companyName, ...changes }) => ({
        ...deal,
        ...changes,
        ...(changes.ownerId === undefined
          ? {}
          : { ownerName: members.find((m) => m.id === changes.ownerId)?.name ?? null }),
        // The link appears once the server says which company this is.
        ...(companyName === undefined ? {} : { companyId: null, companyName }),
      })),
    ),
    // Changes to one deal go to the server in the order they were made.
    scope: { id: `deal-${id}` },
  })

  // A record deleted elsewhere must not linger from the cache.
  if (!query.data || isNotFound(query.error))
    return <Unavailable error={query.error} onRetry={() => void query.refetch()} />
  const deal = query.data
  const save = (changes: Changes) => update.mutateAsync({ id, ...changes })
  /** For controls with nowhere of their own to show a failure. */
  const saveNow = (changes: Changes) =>
    void save(changes).catch(() =>
      toast.error(t('record.saveFailed'), { toasterId: mounted.current ? toasterId : undefined }),
    )
  const amount = formatMoney(deal.amount, deal.currency, locale)
  const changeOwner = (owner: Member | null) => saveNow({ ownerId: owner?.id ?? null })

  return (
    <Frame
      name={deal.title}
      subtitle={[
        deal.companyName,
        deal.contacts[0]?.name ?? null,
        deal.ownerName && t('record.ownedBy', { name: deal.ownerName }),
      ]}
      deleteLabel={t('deals.panel.delete')}
      onDelete={() => void deleteRecord()}
      actions={<StatusBar deal={deal} amount={amount} />}
      fields={
        <>
          <Section title={t('record.fields')}>
            <Fact label={t('deals.panel.title')}>
              <InlineText
                label={t('deals.panel.title')}
                value={deal.title}
                required
                onSave={(title) => save({ title })}
              />
            </Fact>
            <Fact label={t('deals.panel.amount')}>
              <InlineText
                label={t('deals.panel.amount')}
                value={moneyInput(deal.amount, locale)}
                required
                onSave={async (text) => {
                  const next = parseMoney(text)
                  if (next === null || next > maxDealAmount) throw new Error('not an amount')
                  await save({ amount: next })
                }}
              />
            </Fact>
            <CurrencyField currency={deal.currency} onChange={(currency) => saveNow({ currency })} />
            <CloseDateField value={deal.expectedCloseOn} onSave={(expectedCloseOn) => saveNow({ expectedCloseOn })} />
            <OwnerField ownerId={deal.ownerId} ownerName={deal.ownerName} members={members} onChange={changeOwner} />
            {deal.status === 'lost' && deal.lostReason && (
              <Fact label={t('deals.panel.lostReason')}>
                <p className="text-sm break-words">{deal.lostReason}</p>
              </Fact>
            )}
          </Section>
          <div className="border-t border-line" />
          <Section title={t('record.related')}>
            <CompanyField deal={deal} onSave={(companyName) => save({ companyName })} />
            <Contacts deal={deal} />
          </Section>
        </>
      }
      activity={
        <>
          <RecordTasks record={record} />
          <Composer record={record} />
          <Timeline record={record} />
        </>
      }
    />
  )
}

/** Stage, amount and the ways to close or reopen, always in view. */
function StatusBar({ deal, amount }: { deal: Deal; amount: string }) {
  const { t } = useTranslation()
  const { pipelines } = usePipelines()
  const actions = useDealActions(toasterId)
  const [losing, setLosing] = useState(false)
  const bar = useRef<HTMLDivElement>(null)
  const stages = pipelines?.find((p) => p.id === deal.pipelineId)?.stages ?? []
  // The button that was pressed is replaced by others.
  const keepFocus = () => bar.current?.focus()

  return (
    <div
      ref={bar}
      tabIndex={-1}
      className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2 outline-none md:px-6"
    >
      {deal.status === 'open' ? (
        <select
          aria-label={t('deals.panel.stage')}
          className="min-h-9 max-w-full rounded-lg border border-control bg-surface px-2 text-sm"
          value={deal.stageId}
          onChange={(event) => {
            const stage = stages.find((s) => s.id === event.target.value)
            if (stage) actions.move(deal, stage)
          }}
        >
          {stages.length === 0 && <option value={deal.stageId}>{deal.stageName}</option>}
          {stages.map((stage) => (
            <option key={stage.id} value={stage.id}>
              {stage.name}
            </option>
          ))}
        </select>
      ) : (
        <StageBadge deal={deal} />
      )}
      <p className="mr-auto font-semibold tabular-nums">{amount}</p>
      {deal.status === 'open' ? (
        <>
          <Button
            size="sm"
            onClick={() => {
              keepFocus()
              actions.setStatus(deal, 'won')
            }}
          >
            <Trophy size={14} aria-hidden />
            {t('deals.won')}
          </Button>
          <Button size="sm" variant="outline" onClick={() => setLosing(true)}>
            <X size={14} aria-hidden />
            {t('deals.lost')}
          </Button>
        </>
      ) : (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            keepFocus()
            actions.setStatus(deal, 'open', undefined, deal.lostReason ?? undefined)
          }}
        >
          <RotateCcw size={14} aria-hidden />
          {t('deals.reopen')}
        </Button>
      )}
      {losing && (
        <LostDialog
          onClose={() => setLosing(false)}
          onConfirm={(reason) => {
            actions.setStatus(deal, 'lost', reason)
            // After the dialog has handed focus back to a button that is now gone.
            requestAnimationFrame(keepFocus)
          }}
        />
      )}
    </div>
  )
}

function CurrencyField({ currency, onChange }: { currency: Currency; onChange: (currency: Currency) => void }) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs text-muted">
        {t('deals.panel.currency')}
      </label>
      <select
        id={id}
        value={currency}
        className={inputClass}
        onChange={(event) => onChange(event.target.value as Currency)}
      >
        {currencies.map((value) => (
          <option key={value}>{value}</option>
        ))}
      </select>
    </div>
  )
}

/** Saved on leaving or Enter: a date input reports every digit of a half-typed year. */
function CloseDateField({ value, onSave }: { value: string | null; onSave: (value: string | null) => void }) {
  const { t } = useTranslation()
  const id = useId()
  const [draft, setDraft] = useState(value ?? '')
  // Follow the saved value without remounting, which would drop focus.
  const [seen, setSeen] = useState(value)
  if (seen !== value) {
    setSeen(value)
    setDraft(value ?? '')
  }
  const [refused, setRefused] = useState(false)
  const commit = () => {
    if (draft && !isDayInRange(draft)) return setRefused(true)
    if (draft !== (value ?? '')) onSave(draft || null)
  }
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-xs text-muted">
        {t('deals.panel.expectedClose')}
      </label>
      <input
        id={id}
        type="date"
        min={minDay}
        max={maxDay}
        value={draft}
        aria-invalid={refused || undefined}
        aria-describedby={refused ? `${id}-error` : undefined}
        className={inputClass}
        onChange={(event) => {
          setDraft(event.target.value)
          setRefused(false)
        }}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') commit()
        }}
      />
      {refused && (
        <p id={`${id}-error`} role="alert" className="text-xs text-danger">
          {t('deals.panel.dateRange')}
        </p>
      )}
    </div>
  )
}

/** Typing a new name creates the company; an existing one is reused. */
function CompanyField({ deal, onSave }: { deal: Deal; onSave: (name: string | null) => Promise<unknown> }) {
  const { t } = useTranslation()
  const listId = useId()
  const openRecord = useOpenRecord()
  const [typed, setTyped] = useState('')
  const suggestions = useQuery({
    ...trpc.companies.list.queryOptions({ q: typed.trim(), limit: 20 }),
    enabled: typed.trim().length > 0,
  }).data?.items

  return (
    <Fact label={t('deals.panel.company')}>
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <InlineText
            label={t('deals.panel.company')}
            value={deal.companyName ?? ''}
            list={listId}
            onDraft={setTyped}
            onSave={(name) => onSave(name || null)}
          />
        </div>
        {deal.companyId && (
          <Button
            variant="ghost"
            size="icon"
            className="size-8 shrink-0"
            aria-label={t('record.openCompany', { name: deal.companyName })}
            title={t('record.openCompany', { name: deal.companyName })}
            onClick={() => void openRecord({ companyId: deal.companyId as string })}
          >
            <ArrowUpRight size={16} aria-hidden />
          </Button>
        )}
      </div>
      <datalist id={listId}>
        {suggestions?.map((company) => (
          <option key={company.id} value={company.name} />
        ))}
      </datalist>
    </Fact>
  )
}

function Contacts({ deal }: { deal: Deal }) {
  const { t } = useTranslation()
  const openRecord = useOpenRecord()
  const heading = useRef<HTMLParagraphElement>(null)
  const add = useMutation(trpc.deals.addContact.mutationOptions())
  const remove = useMutation(trpc.deals.removeContact.mutationOptions())

  const link = (contactId: string, linked: boolean) =>
    (linked ? add : remove)
      .mutateAsync({ dealId: deal.id, contactId })
      .catch((error: Error) =>
        toast.error(t(error.message === 'TOO_MANY_CONTACTS' ? 'deals.panel.tooManyContacts' : 'record.saveFailed'), {
          toasterId,
        }),
      )
      .finally(() => void invalidateRecords())

  function unlink(contact: { id: string; name: string }) {
    heading.current?.focus()
    queryClient.setQueryData<Deal>(
      trpc.deals.get.queryKey({ id: deal.id }),
      (data) => data && { ...data, contacts: data.contacts.filter((c) => c.id !== contact.id) },
    )
    void link(contact.id, false)
    toast(t('deals.panel.contactRemoved', { name: contact.name }), {
      toasterId,
      duration: undoDuration,
      action: { label: t('record.undo'), onClick: () => void link(contact.id, true) },
    })
  }

  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p ref={heading} tabIndex={-1} className="text-xs text-muted outline-none">
        {t('deals.panel.contacts')}
      </p>
      {deal.contacts.length === 0 && <p className="text-sm text-muted">{t('deals.panel.noContacts')}</p>}
      <ul className="flex flex-col empty:hidden">
        {deal.contacts.map((contact) => (
          <li key={contact.id} className="flex items-center justify-between gap-1">
            <Button
              variant="link"
              size="sm"
              className="min-w-0 justify-start px-0 text-left break-all"
              aria-label={t('deals.panel.openContact', { name: contact.name })}
              onClick={() => void openRecord({ contactId: contact.id })}
            >
              {contact.name}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="size-8 shrink-0"
              aria-label={t('deals.contactPicker.remove', { name: contact.name })}
              onClick={() => unlink(contact)}
            >
              <X size={14} aria-hidden />
            </Button>
          </li>
        ))}
      </ul>
      <ContactPicker
        label={t('deals.contactPicker.add')}
        exclude={deal.contacts.map((c) => c.id)}
        onPick={(contact) => void link(contact.id, true)}
      />
    </div>
  )
}
