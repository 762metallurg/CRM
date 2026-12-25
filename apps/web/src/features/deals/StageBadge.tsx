import { Trophy, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../lib/cn.ts'
import type { Card } from './data.ts'

/** The stage of an open deal, or how a closed one ended. */
export function StageBadge({ deal }: { deal: Pick<Card, 'status' | 'stageName'> }) {
  const { t } = useTranslation()
  const Icon = deal.status === 'won' ? Trophy : deal.status === 'lost' ? X : null
  return (
    <span
      className={cn(
        'inline-flex max-w-full items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-xs text-accent',
        Icon && 'border border-control text-ink',
      )}
    >
      {Icon && <Icon size={12} aria-hidden className="shrink-0" />}
      <span className="truncate">{deal.status === 'open' ? deal.stageName : t(`deals.${deal.status}`)}</span>
    </span>
  )
}
