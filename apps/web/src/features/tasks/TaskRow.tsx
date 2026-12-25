import type { Locale } from '@nytka/shared/constants'
import { Check, Trash2 } from 'lucide-react'
import { Fragment } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { dayOf, isOverdue, timeOf } from '../../lib/due.ts'
import { formatMoney } from '../../lib/money.ts'
import { useOpenRecord } from '../../lib/record.ts'
import type { Task } from './data.ts'
import { daysBetween, formatShortDay, initials } from './format.ts'

/** When it is due, in as few words as say it. */
export function DueLabel({ task, hideToday }: { task: Task; hideToday?: boolean }) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language as Locale
  if (!task.dueOn) return null
  const today = dayOf()
  const time = task.dueAt ? timeOf(task.dueAt) : null

  if (!task.doneAt && isOverdue(task)) {
    const late = daysBetween(task.dueOn, today)
    return (
      <span className="rounded-full bg-danger/10 px-2 py-0.5 text-xs whitespace-nowrap text-danger">
        <span className="sr-only">{t('tasks.overdueBy')} </span>
        {late > 0
          ? new Intl.NumberFormat(locale, { style: 'unit', unit: 'day', unitDisplay: 'long' }).format(late)
          : time}
      </span>
    )
  }
  const day =
    task.dueOn !== today
      ? formatShortDay(task.dueOn, today, locale)
      : hideToday
        ? null
        : new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(0, 'day')
  return <span className="text-sm whitespace-nowrap text-muted">{[day, time].filter(Boolean).join(', ')}</span>
}

interface Props {
  task: Task
  onToggle: (task: Task) => void
  onEdit: (task: Task) => void
  /** Without it the row has no delete button. */
  onDelete?: (task: Task) => void
  /** The record whose panel the row is shown in, which it need not name again. */
  hide?: 'contactId' | 'companyId' | 'dealId'
  /** For a list that already says which rows are today's. */
  hideToday?: boolean
  className?: string
}

/**
 * One task: tick it, open it, or go to what it is about. A list moves between rows by their `data-row-open`
 * button.
 */
export function TaskRow({ task, onToggle, onEdit, onDelete, hide, hideToday, className }: Props) {
  const { t, i18n } = useTranslation()
  const openRecord = useOpenRecord()
  const done = task.doneAt !== null

  const link = (text: string, open: () => void) => (
    <button type="button" className="min-h-6 max-w-full truncate hover:text-ink hover:underline" onClick={open}>
      {text}
    </button>
  )
  const about = [
    task.contactId && hide !== 'contactId' && task.contactName
      ? link(task.contactName, () => void openRecord({ contactId: task.contactId as string }))
      : null,
    task.companyId && hide !== 'companyId' && hide !== 'contactId' && task.companyName
      ? link(task.companyName, () => void openRecord({ companyId: task.companyId as string }))
      : null,
    task.dealId && hide !== 'dealId' && task.dealTitle
      ? link(task.dealTitle, () => void openRecord({ dealId: task.dealId as string }))
      : null,
    task.dealId && hide !== 'dealId' && task.dealAmount ? (
      <span key="amount" className="whitespace-nowrap">
        {formatMoney(task.dealAmount, task.dealCurrency ?? 'UAH', i18n.language as Locale)}
      </span>
    ) : null,
  ].filter((part) => part !== null)

  return (
    <li data-task-row={task.id} className={cn('flex items-center gap-2 py-2 sm:gap-3', className)}>
      <span className="relative flex size-8 shrink-0 items-center justify-center">
        <input
          type="checkbox"
          checked={done}
          onChange={() => onToggle(task)}
          aria-label={t('tasks.done', { title: task.title })}
          className="peer size-6 cursor-pointer appearance-none rounded-full border border-control checked:border-accent checked:bg-accent hover:bg-accent-soft checked:hover:bg-accent"
        />
        <Check
          size={14}
          aria-hidden
          className="pointer-events-none absolute text-accent-ink opacity-0 peer-checked:opacity-100"
        />
      </span>
      <div className="min-w-0 flex-1">
        <button
          type="button"
          data-row-open
          className={cn(
            'block min-h-6 max-w-full text-left text-sm font-medium break-words',
            done && 'text-muted line-through',
          )}
          onClick={() => onEdit(task)}
        >
          {task.title}
        </button>
        {about.length > 0 && (
          <p className="flex min-w-0 flex-wrap items-center gap-x-1.5 text-xs text-muted">
            {about.map((part, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a fixed order of parts
              <Fragment key={index}>
                {index > 0 && <span aria-hidden>·</span>}
                {part}
              </Fragment>
            ))}
          </p>
        )}
      </div>
      <DueLabel task={task} hideToday={hideToday} />
      {task.assigneeName && (
        <span
          title={task.assigneeName}
          className="hidden size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent sm:flex"
        >
          <span aria-hidden>{initials(task.assigneeName)}</span>
          <span className="sr-only">{t('tasks.assignedTo', { name: task.assigneeName })}</span>
        </span>
      )}
      {onDelete && (
        <Button
          variant="ghost"
          size="icon"
          className="shrink-0"
          aria-label={t('tasks.delete', { title: task.title })}
          onClick={() => onDelete(task)}
        >
          <Trash2 size={16} aria-hidden />
        </Button>
      )}
    </li>
  )
}

/**
 * Ticking or deleting can take a row away with the focus in it: move to the row next to it first, so that the
 * keyboard carries on from the same place.
 */
export function leaveRow(container: HTMLElement | null, id: string) {
  const rows = [...(container?.querySelectorAll<HTMLElement>('[data-task-row]') ?? [])]
  const index = rows.findIndex((row) => row.dataset.taskRow === id)
  if (!rows[index]?.contains(document.activeElement)) return
  const next = rows[index + 1] ?? rows[index - 1]
  if (next) next.querySelector<HTMLElement>('[data-row-open]')?.focus()
  else container?.focus()
}
