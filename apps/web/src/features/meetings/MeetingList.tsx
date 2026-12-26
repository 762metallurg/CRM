import type { Locale } from '@nytka/shared/constants'
import { CalendarClock, Video } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../lib/cn.ts'
import { dayOf, timeOf } from '../../lib/due.ts'
import { formatShortDay } from '../tasks/format.ts'
import { type Meeting, meetingSpan, useMeetingTitle } from './data.ts'
import { timeToday } from './span.ts'
import { TestBadge } from './TestBadge.tsx'

// The dialog's library is kept off the first screen.
const MeetingDialog = lazy(() => import('./MeetingDialog.tsx'))

interface Props {
  meetings: Meeting[]
  labelledBy: string
  /** Each row says its day; otherwise all are today's and only the time is said. */
  dated?: boolean
}

/** Meetings as rows, each opening its details. */
export function MeetingList({ meetings, labelledBy, dated }: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language as Locale
  const title = useMeetingTitle()
  const [openId, setOpenId] = useState<string>()
  const opened = meetings.find((meeting) => meeting.id === openId)

  return (
    <>
      <ul aria-labelledby={labelledBy}>
        {meetings.map((meeting) => {
          const { first } = meetingSpan(meeting)
          const today = dayOf()
          // A dated row is for one meeting as a whole; the others are about today.
          const when = dated && !meeting.allDay ? null : timeToday(meeting, today)
          const time =
            !when || when.key === 'range'
              ? `${timeOf(meeting.startsAt)}–${timeOf(meeting.endsAt)}`
              : when.key === 'until'
                ? t('meetings.until', { time: when.to })
                : t('meetings.allDay')
          const over = Date.parse(meeting.endsAt) < Date.now() && !meeting.allDay
          const names = meeting.contacts.map((contact) => contact.name).join(', ')
          return (
            <li key={meeting.id} className="flex items-center gap-2 border-t border-line first:border-t-0">
              <button
                type="button"
                data-row-open
                className="flex min-w-0 flex-1 items-center gap-3 rounded-lg py-2 text-left hover:bg-accent-soft"
                onClick={() => setOpenId(meeting.id)}
              >
                <span
                  aria-hidden
                  className="flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent"
                >
                  <CalendarClock size={16} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn('block text-sm font-medium break-words', over && 'text-muted')}>
                    <span className="sr-only">{t('meetings.meeting')}: </span>
                    {title(meeting)}
                  </span>
                  <span className="block truncate text-xs text-muted">
                    {[dated && formatShortDay(first, today, locale), time, names].filter(Boolean).join(' · ')}
                  </span>
                </span>
                {meeting.test && <TestBadge />}
              </button>
              {meeting.meetingUrl && !over && (
                <a
                  href={meeting.meetingUrl}
                  target="_blank"
                  rel="noreferrer"
                  aria-label={t('meetings.joinLabel', { title: title(meeting) })}
                  className="flex min-h-9 shrink-0 items-center gap-1.5 rounded-lg px-2 text-sm text-accent hover:bg-accent-soft"
                >
                  <Video size={16} aria-hidden />
                  <span className="max-sm:sr-only">{t('meetings.join')}</span>
                </a>
              )}
            </li>
          )
        })}
      </ul>
      {opened && (
        <Suspense fallback={null}>
          <MeetingDialog meeting={opened} onClose={() => setOpenId(undefined)} />
        </Suspense>
      )}
    </>
  )
}
