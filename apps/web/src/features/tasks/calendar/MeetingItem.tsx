import { CalendarClock } from 'lucide-react'
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../../lib/cn.ts'
import { type Meeting, useMeetingTitle } from '../../meetings/data.ts'
import { TestBadge } from '../../meetings/TestBadge.tsx'
import { useCalendar } from './context.ts'

interface Props {
  meeting: Meeting
  time: string | null
  /** On the grid, one short line. */
  compact?: boolean
  className?: string
  style?: CSSProperties
}

/** A meeting among the tasks: another icon and colour, and it cannot be moved or ticked. */
export function MeetingItem({ meeting, time, compact, className, style }: Props) {
  const { t } = useTranslation()
  const { openMeeting } = useCalendar()
  const title = useMeetingTitle()
  return (
    <button
      type="button"
      data-row-open
      data-meeting={meeting.id}
      style={style}
      className={cn(
        'flex min-w-0 items-center gap-1.5 rounded-md border border-accent/40 bg-accent-soft px-1.5 text-left hover:border-accent',
        compact ? 'min-h-6 text-xs' : 'min-h-11 px-3 text-sm',
        className,
      )}
      onClick={() => openMeeting(meeting)}
    >
      <CalendarClock size={12} aria-hidden className="shrink-0 text-accent" />
      <span className="sr-only">{t('meetings.meeting')}: </span>
      <span className="truncate">
        {time && `${time} `}
        {title(meeting)}
      </span>
      {meeting.test && !compact && <TestBadge />}
      {meeting.test && compact && <span className="sr-only">, {t('meetings.test')}</span>}
    </button>
  )
}
