import { useInfiniteQuery } from '@tanstack/react-query'
import { Plus } from 'lucide-react'
import { useId, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { LoadError } from '../../components/LoadError.tsx'
import { useListKeys } from '../../components/list-keys.ts'
import { EmptyState } from '../../components/Page.tsx'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { dayOf, isOverdue } from '../../lib/due.ts'
import { trpc } from '../../lib/trpc.ts'
import { type Task, useTaskActions } from './data.ts'
import { leaveRow, TaskRow } from './TaskRow.tsx'

export type TaskState = 'open' | 'done' | 'all'
type Group = 'overdue' | 'today' | 'later' | 'noDate' | 'done'

function groupOf(task: Task, today: string, now: Date): Group {
  if (!task.dueOn) return 'noDate'
  if (isOverdue(task, now)) return 'overdue'
  return task.dueOn === today ? 'today' : 'later'
}

function usePages(state: 'open' | 'done', assigneeId: string | undefined, enabled: boolean) {
  return useInfiniteQuery(
    trpc.tasks.list.infiniteQueryOptions(
      { state, assigneeId },
      { getNextPageParam: (page) => page.nextCursor, enabled },
    ),
  )
}

interface Props {
  state: TaskState
  assigneeId: string | undefined
  /** False until it is known whose tasks to ask for. */
  ready: boolean
  onEdit: (task: Task) => void
  onAdd: () => void
}

/** Open tasks by when they are due, and finished ones below them, latest first. */
export function TaskList({ state, assigneeId, ready, onEdit, onAdd }: Props) {
  const { t } = useTranslation()
  const container = useRef<HTMLDivElement>(null)
  const actions = useTaskActions()
  const open = usePages('open', assigneeId, ready && state !== 'done')
  const done = usePages('done', assigneeId, ready && state !== 'open')
  const queries = [...(state !== 'done' ? [open] : []), ...(state !== 'open' ? [done] : [])]

  const shortcuts = useListKeys((step) => {
    const rows = [...(container.current?.querySelectorAll<HTMLElement>('[data-row-open]') ?? [])]
    const current = rows.findIndex((row) => row.closest('li')?.contains(document.activeElement))
    rows[Math.max(0, Math.min(rows.length - 1, current + step))]?.focus()
  })

  const failed = queries.find((query) => query.isError && !query.data)
  if (failed)
    return <LoadError message={t('tasks.loadFailed')} retry={t('tasks.retry')} onRetry={() => void failed.refetch()} />
  if (queries.some((query) => query.isPending))
    return (
      <div className="mt-4 rounded-xl border border-line bg-surface p-4">
        <p role="status" className="sr-only">
          {t('tasks.loading')}
        </p>
        {Array.from({ length: 6 }, (_, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: identical placeholders that never reorder
          <div key={index} aria-hidden className="flex items-center gap-3 py-3 motion-safe:animate-pulse">
            <div className="size-6 rounded-full bg-line" />
            <div className="h-3.5 w-1/2 rounded bg-line" />
          </div>
        ))}
      </div>
    )

  const now = new Date()
  const today = dayOf(now)
  const groups: Record<Group, Task[]> = { overdue: [], today: [], later: [], noDate: [], done: [] }
  // A tick moves a row between the two lists before the server has answered.
  if (state !== 'done')
    for (const task of open.data?.pages.flatMap((page) => page.items) ?? [])
      if (!task.doneAt) groups[groupOf(task, today, now)].push(task)
  if (state !== 'open') groups.done = done.data?.pages.flatMap((page) => page.items).filter((task) => task.doneAt) ?? []
  const names = (Object.keys(groups) as Group[]).filter((name) => groups[name].length > 0)

  if (names.length === 0)
    return (
      <EmptyState
        title={t(state === 'done' ? 'tasks.empty.doneTitle' : 'tasks.empty.title')}
        body={t(state === 'done' ? 'tasks.empty.doneBody' : 'tasks.empty.body')}
      >
        <Button onClick={onAdd}>
          <Plus size={16} aria-hidden />
          {t('tasks.add')}
        </Button>
      </EmptyState>
    )

  const act = (action: (task: Task) => void) => (task: Task) => {
    leaveRow(container.current, task.id)
    action(task)
  }
  const more = (query: typeof open, label: string) =>
    query.hasNextPage && (
      <Button
        variant="outline"
        className="self-center"
        disabled={query.isFetchingNextPage}
        onClick={() => void query.fetchNextPage()}
      >
        {label}
      </Button>
    )

  return (
    <div ref={container} tabIndex={-1} className="mt-4 flex flex-col gap-4 outline-none">
      {names.map((name) => (
        <Section
          key={name}
          name={name}
          count={groups[name].length}
          // Only part of the list is loaded, so the count is a lower bound.
          partial={name === 'done' ? done.hasNextPage : open.hasNextPage}
        >
          {groups[name].map((task) => (
            <TaskRow
              key={task.id}
              task={task}
              hideToday={name === 'today'}
              className="border-t border-line first:border-t-0"
              onToggle={act(actions.toggle)}
              onEdit={onEdit}
              onDelete={act(actions.remove)}
            />
          ))}
        </Section>
      ))}
      {state !== 'done' && more(open, t('tasks.more'))}
      {state !== 'open' && more(done, t('tasks.moreDone'))}
      {/* Single-key shortcuts must be possible to turn off (WCAG 2.1.4). */}
      <label className="hidden min-h-8 items-center gap-2 self-end text-xs text-muted md:flex">
        <input
          type="checkbox"
          className="size-4 accent-accent"
          checked={shortcuts.enabled}
          onChange={(event) => shortcuts.setEnabled(event.target.checked)}
        />
        {t('tasks.shortcuts')}
      </label>
    </div>
  )
}

function Section({
  name,
  count,
  partial,
  children,
}: {
  name: Group
  count: number
  partial: boolean
  children: React.ReactNode
}) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <section aria-labelledby={id} className="rounded-xl border border-line bg-surface px-3 pt-3 pb-1 sm:px-4">
      <h2 id={id} className={cn('flex items-center gap-2 font-semibold', name === 'overdue' && 'text-danger')}>
        {t(`tasks.group.${name}`)}
        <span className="rounded-full bg-accent-soft px-2 text-xs leading-5 font-medium text-ink">
          {count}
          {partial && '+'}
        </span>
      </h2>
      <ul aria-labelledby={id}>{children}</ul>
    </section>
  )
}
