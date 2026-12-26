import { useDroppable } from '@dnd-kit/core'
import type { Locale } from '@nytka/shared/constants'
import type { CSSProperties } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../../lib/cn.ts'
import type { DayMeeting } from '../../meetings/data.ts'
import type { Task } from '../data.ts'
import { formatDay } from '../format.ts'
import { useCalendar } from './context.ts'
import { DayButton } from './DayButton.tsx'
import { placeDay } from './dates.ts'
import { type Days, dayEntries, type Entry } from './entries.ts'
import { Item } from './Item.tsx'
import { MeetingItem } from './MeetingItem.tsx'

const hourPx = 48
const untimedShown = 3
/** The hours shown even when empty; tasks outside them widen the range. */
const workday = { from: 8, to: 19 }
const columns = 'grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]'
const over = 'bg-accent-soft outline-2 -outline-offset-2 outline-accent'

const minutes = (entry: Entry) => {
  const [hour = 0, minute = 0] = (entry.time as string).split(':').map(Number)
  return hour * 60 + minute
}

const item = (entry: Entry, style?: CSSProperties) =>
  entry.task ? (
    <Item key={entry.key} task={entry.task} compact style={style} />
  ) : (
    <MeetingItem key={entry.key} meeting={entry.meeting} time={entry.time} compact style={style} />
  )

function Slot({ day, hour }: { day: string; hour: number }) {
  const drop = useDroppable({ id: `slot:${day}:${hour}`, data: { day, hour } })
  return (
    <div ref={drop.setNodeRef} style={{ height: hourPx }} className={cn('border-t border-line', drop.isOver && over)} />
  )
}

function Untimed({ day, entries }: { day: string; entries: Entry[] }) {
  const { t } = useTranslation()
  const { openDay } = useCalendar()
  const drop = useDroppable({ id: `untimed:${day}`, data: { day, hour: null } })
  const rest = entries.length - untimedShown
  return (
    <div
      ref={drop.setNodeRef}
      data-date={day}
      className={cn('flex min-h-9 min-w-0 flex-col gap-0.5 border-l border-line p-1', drop.isOver && over)}
    >
      {entries.slice(0, untimedShown).map((entry) => item(entry))}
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
    </div>
  )
}

function Timed({ day, entries, from, hours }: { day: string; entries: Entry[]; from: number; hours: number[] }) {
  const { t } = useTranslation()
  const { openDay } = useCalendar()
  const placed = placeDay(entries.map((entry) => ({ entry, start: minutes(entry) })))
  return (
    <div data-date={day} className="relative min-w-0 border-l border-line">
      {hours.map((hour) => (
        <Slot key={hour} day={day} hour={hour} />
      ))}
      {placed.map((place) => {
        const style = {
          position: 'absolute' as const,
          top: ((place.start - from * 60) / 60) * hourPx + 2,
          height: hourPx - 4,
          left: `calc(${place.column * (100 / place.columns)}% + 2px)`,
          width: `calc(${100 / place.columns}% - 4px)`,
        }
        return place.item ? (
          item(place.item.entry, style)
        ) : (
          <button
            key={`more-${place.start}`}
            type="button"
            data-more={day}
            style={style}
            className="truncate rounded-md border border-line bg-surface px-1 text-xs font-medium text-accent hover:bg-accent-soft"
            onClick={() => openDay(day)}
          >
            {t('tasks.calendar.more', { n: place.more })}
          </button>
        )
      })}
    </div>
  )
}

export function WeekGrid({ days, byDay, meetings }: { days: string[]; byDay: Days<Task>; meetings: Days<DayMeeting> }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language as Locale
  const all = days.map((day) => {
    const tasks = byDay.get(day) ?? []
    const met = meetings.get(day) ?? []
    const entries = dayEntries(tasks, met)
    return {
      day,
      count: tasks.length,
      meetings: met.length,
      untimed: entries.filter((x) => !x.time),
      timed: entries.filter((x) => x.time),
    }
  })
  const starts = all.flatMap((d) => d.timed.map((entry) => Math.floor(minutes(entry) / 60)))
  const from = Math.min(workday.from, ...starts)
  const to = Math.max(workday.to, ...starts.map((hour) => hour + 1))
  const hours = Array.from({ length: to - from }, (_, index) => from + index)

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <div className={columns}>
        <div />
        {all.map(({ day, count, meetings }) => (
          <div key={day} className="border-l border-line p-1">
            <DayButton day={day} count={count} meetings={meetings}>
              {formatDay(day, locale, { weekday: 'short', day: 'numeric' })}
            </DayButton>
          </div>
        ))}
      </div>
      <div className={cn(columns, 'border-t border-line')}>
        <div className="p-1 text-xs text-muted">{t('tasks.calendar.untimed')}</div>
        {all.map(({ day, untimed }) => (
          <Untimed key={day} day={day} entries={untimed} />
        ))}
      </div>
      <div className={cn(columns, 'border-t border-line')}>
        <div aria-hidden>
          {hours.map((hour) => (
            <div key={hour} style={{ height: hourPx }} className="border-t border-line px-2 text-xs text-muted">
              {`${String(hour).padStart(2, '0')}:00`}
            </div>
          ))}
        </div>
        {all.map(({ day, timed }) => (
          <Timed key={day} day={day} entries={timed} from={from} hours={hours} />
        ))}
      </div>
    </div>
  )
}
