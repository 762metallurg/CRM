import { useDraggable } from '@dnd-kit/core'
import { Circle, CircleCheck, MoreHorizontal, TriangleAlert } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import type { CSSProperties, KeyboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../../lib/cn.ts'
import { addDays, isOverdue, timeOf } from '../../../lib/due.ts'
import type { Task } from '../data.ts'
import { useCalendar } from './context.ts'

/** Colour, icon and words together say the state. */
export const look = (task: Task) =>
  task.doneAt
    ? { icon: CircleCheck, state: 'done' as const, tone: 'border-transparent bg-canvas text-muted line-through' }
    : isOverdue(task)
      ? { icon: TriangleAlert, state: 'overdue' as const, tone: 'border-transparent bg-danger/10' }
      : { icon: Circle, state: null, tone: 'border-line bg-surface' }

/** The icon, time and title, as on the grid and under the pointer while dragging. */
export function ItemFace({ task }: { task: Task }) {
  const { t } = useTranslation()
  const { icon: Icon, state } = look(task)
  return (
    <>
      <Icon size={12} aria-hidden className={cn('shrink-0', state === 'overdue' && 'text-danger')} />
      <span className="truncate">
        {task.dueAt && `${timeOf(task.dueAt)} `}
        {task.title}
      </span>
      {state && <span className="sr-only">, {t(`tasks.calendar.${state}`)}</span>}
    </>
  )
}

interface Props {
  task: Task
  /** On the grid: draggable, and the menu button waits for the pointer or the focus. */
  compact?: boolean
  className?: string
  style?: CSSProperties
}

export function Item({ task, compact, className, style }: Props) {
  const { t } = useTranslation()
  const calendar = useCalendar()
  const drag = useDraggable({ id: task.id, data: { task }, disabled: !compact })
  const dueOn = task.dueOn as string

  function onKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    const steps: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    const step = steps[event.key]
    if (event.shiftKey && step) calendar.move(task, addDays(dueOn, step))
    else if (event.key === ' ') calendar.toggle(task)
    // The physical key: a Ukrainian layout types other letters on it.
    else if (calendar.shortcuts && !event.shiftKey && event.code === 'KeyT')
      calendar.move(task, addDays(calendar.today, 1))
    else if (calendar.shortcuts && !event.shiftKey && event.code === 'KeyM') calendar.pickDay(task)
    else return
    event.preventDefault()
  }

  const itemClass =
    'flex min-h-9 cursor-pointer items-center justify-between gap-4 rounded-md px-2 text-sm outline-none data-highlighted:bg-accent-soft'
  const hint = (key: string) => (
    <kbd aria-hidden className="font-sans text-xs text-muted">
      {key}
    </kbd>
  )

  return (
    <div
      ref={drag.setNodeRef}
      {...drag.listeners}
      data-task={task.id}
      style={style}
      className={cn(
        'group relative flex min-w-0 items-stretch rounded-md border text-left',
        look(task).tone,
        compact ? 'touch-none text-xs' : 'text-sm',
        drag.isDragging && 'opacity-40',
        className,
      )}
    >
      <button
        type="button"
        data-row-open
        aria-keyshortcuts="Space Shift+ArrowLeft Shift+ArrowRight Shift+ArrowUp Shift+ArrowDown"
        className={cn(
          'flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-1.5 text-left',
          compact ? 'min-h-6' : 'min-h-11 px-3',
        )}
        onClick={() => calendar.edit(task)}
        onKeyDown={onKeyDown}
        // Some browsers click a button when Space is let go.
        onKeyUp={(event) => event.key === ' ' && event.preventDefault()}
      >
        <ItemFace task={task} />
      </button>
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label={t('tasks.calendar.menu', { title: task.title })}
            // A press here opens the menu; it does not start a drag.
            onPointerDown={(event) => event.stopPropagation()}
            className={cn(
              'flex shrink-0 items-center justify-center rounded-md text-muted hover:bg-accent-soft hover:text-ink',
              compact
                ? 'absolute inset-y-0 right-0 w-6 bg-surface opacity-0 focus-visible:opacity-100 group-focus-within:opacity-100 group-hover:opacity-100 aria-expanded:opacity-100'
                : 'w-11',
            )}
          >
            <MoreHorizontal size={14} aria-hidden />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="end"
            className="z-50 min-w-52 rounded-lg border border-line bg-surface p-1 shadow-xl"
          >
            <DropdownMenu.Item className={itemClass} onSelect={() => calendar.edit(task)}>
              {t('tasks.calendar.open')}
              {hint('Enter')}
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={() => calendar.toggle(task)}>
              {t(task.doneAt ? 'tasks.calendar.reopen' : 'tasks.calendar.complete')}
              {hint(t('tasks.calendar.space'))}
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="my-1 h-px bg-line" />
            <DropdownMenu.Label className="px-2 py-1 text-xs text-muted">
              {t('tasks.calendar.moveTo')}
            </DropdownMenu.Label>
            <DropdownMenu.Item className={itemClass} onSelect={() => calendar.move(task, addDays(calendar.today, 1))}>
              {t('tasks.calendar.tomorrow')}
              {calendar.shortcuts && hint('T')}
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={() => calendar.move(task, addDays(dueOn, 7))}>
              {t('tasks.calendar.nextWeek')}
              {hint('Shift ↓')}
            </DropdownMenu.Item>
            <DropdownMenu.Item className={itemClass} onSelect={() => calendar.pickDay(task)}>
              {t('tasks.calendar.pickDate')}
              {calendar.shortcuts && hint('M')}
            </DropdownMenu.Item>
            <DropdownMenu.Separator className="my-1 h-px bg-line" />
            <DropdownMenu.Item className={cn(itemClass, 'text-danger')} onSelect={() => calendar.remove(task)}>
              {t('tasks.calendar.delete')}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
  )
}
