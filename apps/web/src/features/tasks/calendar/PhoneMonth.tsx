import type { Locale } from '@nytka/shared/constants'
import { Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../../components/ui/button.tsx'
import { cn } from '../../../lib/cn.ts'
import { isOverdue } from '../../../lib/due.ts'
import type { Task } from '../data.ts'
import { formatDay, formatLongDay } from '../format.ts'
import { useCalendar } from './context.ts'
import { Item } from './Item.tsx'

const dots = 3

interface Props {
  days: string[]
  selected: string
  byDay: Map<string, Task[]>
  onSelect: (day: string) => void
}

/** A month of dots, and the selected day as a list under it. */
export function PhoneMonth({ days, selected, byDay, onSelect }: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language as Locale
  const { today, add } = useCalendar()
  const tasks = byDay.get(selected) ?? []

  return (
    <>
      <div className="grid grid-cols-7 gap-y-1 text-center">
        {days.slice(0, 7).map((day) => (
          <div key={day} aria-hidden className="text-xs text-muted">
            {formatDay(day, locale, { weekday: 'short' })}
          </div>
        ))}
        {days.map((day) => {
          const due = byDay.get(day) ?? []
          const late = due.filter((task) => !task.doneAt && isOverdue(task)).length
          return (
            <button
              key={day}
              type="button"
              data-day-button={day}
              aria-pressed={day === selected}
              aria-current={day === today ? 'date' : undefined}
              aria-label={[
                formatDay(day, locale, { weekday: 'long', day: 'numeric', month: 'long' }),
                t('tasks.calendar.count', { count: due.length }),
                late > 0 && t('tasks.calendar.late', { count: late }),
              ]
                .filter(Boolean)
                .join(', ')}
              className={cn(
                'flex min-h-11 flex-col items-center justify-center gap-1 rounded-lg border border-transparent text-sm',
                !day.startsWith(selected.slice(0, 7)) && 'text-muted',
                day === today && 'font-bold text-accent',
                day === selected && 'border-accent bg-accent-soft',
              )}
              onClick={() => onSelect(day)}
            >
              {Number(day.slice(8))}
              <span aria-hidden className="flex h-1.5 gap-0.5">
                {due.slice(0, dots).map((task) => (
                  <span
                    key={task.id}
                    className={cn(
                      'size-1.5 rounded-full',
                      task.doneAt ? 'bg-line' : isOverdue(task) ? 'bg-danger' : 'bg-muted',
                    )}
                  />
                ))}
              </span>
            </button>
          )
        })}
      </div>
      <section aria-label={formatLongDay(selected, locale)} data-date={selected} className="mt-4">
        <h3 className="font-semibold">
          {formatLongDay(selected, locale)} · {t('tasks.calendar.count', { count: tasks.length })}
        </h3>
        <div className="mt-2 flex flex-col gap-2">
          {tasks.map((task) => (
            <Item key={task.id} task={task} />
          ))}
          <Button variant="outline" onClick={() => add({ day: selected })}>
            <Plus size={16} aria-hidden />
            {t('tasks.calendar.addForDay')}
          </Button>
        </div>
      </section>
    </>
  )
}
