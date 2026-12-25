import type { Locale } from '@nytka/shared/constants'
import type { inferOutput } from '@trpc/tanstack-react-query'
import { TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { dayOf } from '../../lib/due.ts'
import { formatMoney } from '../../lib/money.ts'
import { useOpenRecord } from '../../lib/record.ts'
import type { trpc } from '../../lib/trpc.ts'

type Deal = inferOutput<typeof trpc.deals.list>['items'][number]

const daysSince = (moment: string) =>
  Math.round((Date.parse(dayOf()) - Date.parse(dayOf(new Date(moment)))) / 86_400_000)

interface Props {
  deals: Deal[]
  labelledBy: string
  onPlan: (dealId: string) => void
}

/** Open deals with no task to come, the longest untouched first. */
export function Unplanned({ deals, labelledBy, onPlan }: Props) {
  const { t, i18n } = useTranslation()
  const openRecord = useOpenRecord()
  const sorted = [...deals].sort((a, b) => a.lastActivityAt.localeCompare(b.lastActivityAt))

  return (
    <ul aria-labelledby={labelledBy}>
      {sorted.map((deal) => {
        const idle = daysSince(deal.lastActivityAt)
        return (
          <li key={deal.id} className="flex items-center gap-3 border-t border-line py-2 first:border-t-0">
            <TriangleAlert size={16} aria-hidden className="mx-2 shrink-0 text-warning" />
            <div className="min-w-0 flex-1">
              <button
                type="button"
                data-row-open
                className="block min-h-6 max-w-full text-left text-sm font-medium break-words"
                onClick={() => void openRecord({ dealId: deal.id })}
              >
                {deal.title}
              </button>
              <p className="text-xs break-words text-muted">
                {[
                  deal.companyName,
                  formatMoney(deal.amount, deal.currency, i18n.language as Locale),
                  idle > 0 ? t('agenda.idle', { count: idle }) : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <Button
              variant="outline"
              className="shrink-0"
              aria-label={t('agenda.planFor', { title: deal.title })}
              onClick={() => onPlan(deal.id)}
            >
              {t('agenda.plan')}
            </Button>
          </li>
        )
      })}
    </ul>
  )
}
