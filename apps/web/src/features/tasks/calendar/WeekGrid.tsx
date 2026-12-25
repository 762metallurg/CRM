import { useDroppable } from '@dnd-kit/core'
import type { Locale } from '@nytka/shared/constants'
import { useTranslation } from 'react-i18next'
import { cn } from '../../../lib/cn.ts'
import { timeOf } from '../../../lib/due.ts'
import type { Task } from '../data.ts'
import { formatDay } from '../format.ts'
import { useCalendar } from './context.ts'
import { DayButton } from './DayButton.tsx'
import { placeDay } from './dates.ts'
import { Item } from './Item.tsx'

const hourPx = 48
const untimedShown = 3
/** The hours shown even when empty; tasks outside them widen the range. */
const workday = { from: 8, to: 19 }
const columns = 'grid grid-cols-[3.5rem_repeat(7,minmax(0,1fr))]'
const over = 'bg-accent-soft outline-2 -outline-offset-2 outline-accent'

const minutes = (task: Task) => {
  const [hour = 0, minute = 0] = timeOf(task.dueAt as string)
    .split(':')
    .map(Number)
  return hour * 60 + minute
}

function Slot({ day, hour }: { day: string; hour: number }) {
  const drop = useDroppable({ id: `slot:${day}:${hour}`, data: { day, hour } })
  return (
    <div ref={drop.setNodeRef} style={{ height: hourPx }} className={cn('border-t border-line', drop.isOver && over)} />
  )
}

function Untimed({ day, tasks }: { day: string; tasks: Task[] }) {
  const { t } = useTranslation()
  const { openDay } = useCalendar()
  const drop = useDroppable({ id: `untimed:${day}`, data: { day, hour: null } })
  const rest = tasks.length - untimedShown
  return (
    <div
      ref={drop.setNodeRef}
      data-date={day}
      className={cn('flex min-h-9 min-w-0 flex-col gap-0.5 border-l border-line p-1', drop.isOver && over)}
    >
      {tasks.slice(0, untimedShown).map((task) => (
        <Item key={task.id} task={task} compact />
      ))}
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

function Timed({ day, tasks, from, hours }: { day: string; tasks: Task[]; from: number; hours: number[] }) {
  const { t } = useTranslation()
  const { openDay } = useCalendar()
  const placed = placeDay(tasks.map((task) => ({ task, start: minutes(task) })))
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
          <Item key={place.item.task.id} task={place.item.task} compact style={style} />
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

export function WeekGrid({ days, byDay }: { days: string[]; byDay: Map<string, Task[]> }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language as Locale
  const all = days.map((day) => {
    const tasks = byDay.get(day) ?? []
    return { day, count: tasks.length, untimed: tasks.filter((x) => !x.dueAt), timed: tasks.filter((x) => x.dueAt) }
  })
  const starts = all.flatMap((d) => d.timed.map((task) => Math.floor(minutes(task) / 60)))
  const from = Math.min(workday.from, ...starts)
  const to = Math.max(workday.to, ...starts.map((hour) => hour + 1))
  const hours = Array.from({ length: to - from }, (_, index) => from + index)

  return (
    <div className="overflow-hidden rounded-xl border border-line bg-surface">
      <div className={columns}>
        <div />
        {all.map(({ day, count }) => (
          <div key={day} className="border-l border-line p-1">
            <DayButton day={day} count={count}>
              {formatDay(day, locale, { weekday: 'short', day: 'numeric' })}
            </DayButton>
          </div>
        ))}
      </div>
      <div className={cn(columns, 'border-t border-line')}>
        <div className="p-1 text-xs text-muted">{t('tasks.calendar.untimed')}</div>
        {all.map(({ day, untimed }) => (
          <Untimed key={day} day={day} tasks={untimed} />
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
          <Timed key={day} day={day} tasks={timed} from={from} hours={hours} />
        ))}
      </div>
    </div>
  )
}
