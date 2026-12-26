import type { Locale } from '@nytka/shared/constants'
import { Calendar, CalendarClock, TriangleAlert } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../lib/cn.ts'
import { addDays, dayOf, isOverdue, timeOf } from '../../lib/due.ts'
import type { Card } from './data.ts'

/** "today, 11:00", "tomorrow", "15 Jan". */
function formatDue(due: NonNullable<Card['nextStep']>, locale: Locale) {
  const day = due.dueAt ? dayOf(new Date(due.dueAt)) : due.dueOn
  if (!day) return null
  const today = dayOf()
  const near = [-1, 0, 1].find((offset) => addDays(today, offset) === day)
  const date =
    near === undefined
      ? new Intl.DateTimeFormat(locale, {
          day: 'numeric',
          month: 'short',
          year: day.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
          timeZone: 'UTC',
        }).format(new Date(`${day}T00:00:00Z`))
      : new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(near, 'day')
  return due.dueAt ? `${date}, ${timeOf(due.dueAt)}` : date
}

/** An open deal's next task, or a warning that it has none. Words and icons, never colour alone. */
export function NextStep({ deal, className }: { deal: Pick<Card, 'status' | 'nextStep'>; className?: string }) {
  const { t, i18n } = useTranslation()
  if (deal.status !== 'open') return null
  const step = deal.nextStep
  // A meeting that has started is going on, not late.
  const overdue = step?.kind === 'task' && isOverdue(step)
  const Icon = !step ? TriangleAlert : overdue || step.kind === 'meeting' ? CalendarClock : Calendar
  const when = step && formatDue(step, i18n.language as Locale)
  const title =
    step?.kind === 'meeting'
      ? t('deals.next.meeting', { title: step.title || t(step.test ? 'meetings.testTitle' : 'meetings.noTitle') })
      : step?.title
  return (
    <p
      className={cn(
        // Wraps rather than truncates: the word "overdue" comes last and must not be cut off.
        'flex min-w-0 items-start gap-1.5 text-xs whitespace-normal',
        !step ? 'text-warning' : overdue ? 'font-medium text-danger' : 'text-muted',
        className,
      )}
    >
      <Icon size={14} aria-hidden className="mt-px shrink-0" />
      <span className="min-w-0 break-words">
        {!step
          ? t('deals.next.none')
          : !when
            ? t('deals.next.undated', { title })
            : t(overdue ? 'deals.next.overdue' : 'deals.next.step', { title, when })}
      </span>
    </p>
  )
}
