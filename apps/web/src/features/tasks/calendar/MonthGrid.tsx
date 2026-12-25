import { useDroppable } from '@dnd-kit/core'
import type { Locale } from '@nytka/shared/constants'
import { useTranslation } from 'react-i18next'
import { cn } from '../../../lib/cn.ts'
import type { DayMeeting } from '../../meetings/data.ts'
import type { Task } from '../data.ts'
import { formatDay } from '../format.ts'
import { useCalendar } from './context.ts'
import { DayButton } from './DayButton.tsx'
import { type Days, dayEntries } from './entries.ts'
import { Item } from './Item.tsx'
import { MeetingItem } from './MeetingItem.tsx'

const perDay = 3

interface DayProps {
  day: string
  tasks: Task[]
  meetings: DayMeeting[]
  outside: boolean
}

function Day({ day, tasks, meetings, outside }: DayProps) {
  const { t } = useTranslation()
  const { openDay } = useCalendar()
  const drop = useDroppable({ id: `day:${day}`, data: { day } })
  const entries = dayEntries(tasks, meetings)
  const rest = entries.length - perDay
  return (
    <li
      ref={drop.setNodeRef}
      data-date={day}
      className={cn(
        'flex min-h-28 min-w-0 flex-col gap-0.5 border-t border-l border-line p-1 [&:nth-child(7n+1)]:border-l-0',
        outside && 'bg-canvas text-muted',
        drop.isOver && 'bg-accent-soft outline-2 -outline-offset-2 outline-accent',
      )}
    >
      <div>
        <DayButton day={day} count={tasks.length} meetings={meetings.length} />
      </div>
      {entries
        .slice(0, perDay)
        .map((entry) =>
          entry.task ? (
            <Item key={entry.key} task={entry.task} compact />
          ) : (
            <MeetingItem key={entry.key} meeting={entry.meeting} time={entry.time} compact />
          ),
        )}
      {rest > 0 && (
        <button
          type="button"
          data-more={day}
          className="min-h-6 self-start rounded-md px-1.5 text-xs font-medium text-accent hover:bg-accent-soft"
          onClick={() => openDay(day)}
        >
          {t('tasks.calendar.more', { n: rest })}
        </button>
      )}
    </li>
  )
}

interface Props {
  days: string[]
  month: string
  byDay: Days<Task>
  meetings: Days<DayMeeting>
}

export function MonthGrid({ days, month, byDay, meetings }: Props) {
  const { i18n } = useTranslation()
  const locale = i18n.language as Locale
  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      {/* Each day's button says its weekday. */}
      <div aria-hidden className="grid grid-cols-7 text-xs text-muted">
        {days.slice(0, 7).map((day) => (
          <div key={day} className="p-2">
            {formatDay(day, locale, { weekday: 'short' })}
          </div>
        ))}
      </div>
      <ol className="grid grid-cols-7">
        {days.map((day) => (
          <Day
            key={day}
            day={day}
            tasks={byDay.get(day) ?? []}
            meetings={meetings.get(day) ?? []}
            outside={!day.startsWith(month)}
          />
        ))}
      </ol>
    </div>
  )
}
