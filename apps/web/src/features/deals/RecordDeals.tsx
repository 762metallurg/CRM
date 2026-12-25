import type { RecordRef } from '@nytka/shared'
import type { Locale } from '@nytka/shared/constants'
import { useQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { formatMoney } from '../../lib/money.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { trpc } from '../../lib/trpc.ts'
import { NewDealDialog } from './NewDealDialog.tsx'
import { NextStep } from './NextStep.tsx'
import { StageBadge } from './StageBadge.tsx'

const limit = 20

/** The deals of a contact or company, with a way to add one. */
export function RecordDeals({ record }: { record: RecordRef }) {
  const { t, i18n } = useTranslation()
  const headingId = useId()
  const openRecord = useOpenRecord()
  const [adding, setAdding] = useState(false)
  const byContact = 'contactId' in record
  const deals = useQuery(trpc.deals.list.queryOptions({ ...record, limit }))
  // Both are already loaded by the panel around this.
  const contact = useQuery(
    trpc.contacts.get.queryOptions({ id: byContact ? record.contactId : '' }, { enabled: byContact }),
  ).data
  const company = useQuery(
    trpc.companies.get.queryOptions({ id: byContact ? '' : record.companyId }, { enabled: !byContact }),
  ).data
  const contactCompany = contact?.companyId && contact.companyName

  return (
    <section aria-labelledby={headingId} className="flex shrink-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 id={headingId} className="text-sm font-semibold">
          {t('deals.record.title')}
        </h3>
        <Button variant="ghost" size="sm" onClick={() => setAdding(true)}>
          <Plus size={14} aria-hidden />
          {t('deals.record.add')}
        </Button>
      </div>
      {deals.isError && !deals.data && (
        <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
          {t('deals.loadFailed')}
          <Button variant="outline" size="sm" onClick={() => void deals.refetch()}>
            {t('deals.retry')}
          </Button>
        </div>
      )}
      {deals.data?.items.length === 0 && <p className="text-sm text-muted">{t('deals.record.empty')}</p>}
      <ul className="flex flex-col gap-2 empty:hidden">
        {deals.data?.items.map((deal) => (
          <li key={deal.id} className="rounded-lg border border-line px-3 py-2">
            <div className="flex flex-wrap items-center gap-x-2">
              <button
                type="button"
                className="min-h-6 min-w-0 flex-1 text-left text-sm font-medium break-words hover:underline"
                onClick={() => void openRecord({ dealId: deal.id })}
              >
                {deal.title}
              </button>
              <StageBadge deal={deal} />
              <span className="text-sm font-semibold tabular-nums">
                {formatMoney(deal.amount, deal.currency, i18n.language as Locale)}
              </span>
            </div>
            <NextStep deal={deal} />
          </li>
        ))}
      </ul>
      {deals.data?.nextCursor && <p className="text-xs text-muted">{t('deals.record.more', { count: limit })}</p>}
      <NewDealDialog
        open={adding}
        onOpenChange={setAdding}
        toasterId="record"
        contact={contact && { id: contact.id, name: contact.name }}
        company={
          company
            ? { id: company.id, name: company.name }
            : contactCompany
              ? { id: contact.companyId as string, name: contactCompany }
              : undefined
        }
      />
    </section>
  )
}
