import type { Locale } from '@nytka/shared/constants'
import { useTranslation } from 'react-i18next'
import { cn } from '../../../lib/cn.ts'
import { formatDay } from '../format.ts'
import { useCalendar } from './context.ts'

/** A day's number on the grid; pressing it lists everything due that day. */
export function DayButton(props: { day: string; count: number; meetings: number; children?: string }) {
  const { day, count, meetings, children } = props
  const { t, i18n } = useTranslation()
  const { today, openDay } = useCalendar()
  const text = children ?? String(Number(day.slice(8)))
  const date = formatDay(day, i18n.language as Locale, { weekday: 'long', day: 'numeric', month: 'long' })
  return (
    <button
      type="button"
      data-day-button={day}
      aria-current={day === today ? 'date' : undefined}
      aria-label={[
        text,
        date,
        t('tasks.calendar.count', { count }),
        meetings > 0 && t('meetings.count', { count: meetings }),
      ]
        .filter(Boolean)
        .join(', ')}
      className={cn(
        'flex h-6 min-w-6 items-center justify-center rounded-md px-1 text-xs hover:bg-accent-soft',
        day === today && 'bg-accent font-semibold text-accent-ink hover:bg-accent',
      )}
      onClick={() => openDay(day)}
    >
      {text}
    </button>
  )
}
