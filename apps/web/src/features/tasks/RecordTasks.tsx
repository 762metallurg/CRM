import type { TimelineRecord } from '@nytka/shared'
import { useQuery } from '@tanstack/react-query'
import { Plus, TriangleAlert } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { toasterId } from '../../lib/toaster.ts'
import { trpc } from '../../lib/trpc.ts'
import { type Task, useTaskActions } from './data.ts'
import { TaskDialog } from './TaskDialog.tsx'
import { leaveRow, TaskRow } from './TaskRow.tsx'

const collapsed = 3

/** The open tasks of a record, the soonest first as its next step, with a way to add one. */
export function RecordTasks({ record }: { record: TimelineRecord }) {
  const { t } = useTranslation()
  const headingId = useId()
  const list = useRef<HTMLUListElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const [all, setAll] = useState(false)
  const [dialog, setDialog] = useState<{ open: boolean; task?: Task }>({ open: false })
  const actions = useTaskActions(toasterId)
  const query = useQuery(trpc.tasks.list.queryOptions({ ...record, limit: 50 }))
  const tasks = query.data?.items.filter((task) => !task.doneAt) ?? []
  const shown = all ? tasks : tasks.slice(0, collapsed)
  const hide = 'contactId' in record ? 'contactId' : 'companyId' in record ? 'companyId' : 'dealId'

  /** Before a row goes: to the one next to it, or to the button that adds one when it was the last. */
  function leave(id: string) {
    leaveRow(list.current, id)
    if (tasks.length === 1 && list.current?.contains(document.activeElement)) addButton.current?.focus()
  }

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <h3 id={headingId} className="text-sm font-semibold">
          {t('tasks.record.title')}
        </h3>
        <Button ref={addButton} variant="outline" size="sm" onClick={() => setDialog({ open: true })}>
          <Plus size={16} aria-hidden />
          {t('tasks.add')}
        </Button>
      </div>

      {query.isPending ? (
        <div role="status" className="h-12 rounded-lg bg-line motion-safe:animate-pulse">
          <span className="sr-only">{t('tasks.loading')}</span>
        </div>
      ) : query.isError && !query.data ? (
        <div role="alert" className="flex flex-wrap items-center gap-3 text-sm">
          {t('tasks.loadFailed')}
          <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
            {t('tasks.retry')}
          </Button>
        </div>
      ) : tasks.length === 0 ? (
        <p className="flex items-center gap-2 rounded-lg bg-warning-soft p-3 text-sm text-warning">
          <TriangleAlert size={16} aria-hidden className="shrink-0" />
          {t('tasks.record.none')}
        </p>
      ) : (
        <ul ref={list} tabIndex={-1} aria-labelledby={headingId} className="flex flex-col gap-1">
          {shown.map((task, index) => (
            <TaskRow
              key={task.id}
              task={task}
              hide={hide}
              className={cn('rounded-lg border px-2', index === 0 ? 'border-accent bg-accent-soft' : 'border-line')}
              onToggle={(item) => {
                leave(item.id)
                actions.toggle(item)
              }}
              onEdit={(item) => setDialog({ open: true, task: item })}
              onDelete={(item) => {
                leave(item.id)
                actions.remove(item)
              }}
            />
          ))}
        </ul>
      )}
      {tasks.length > collapsed && (
        <Button variant="link" size="sm" className="self-start px-0" onClick={() => setAll((value) => !value)}>
          {all ? t('tasks.record.fewer') : t('tasks.record.more', { n: tasks.length - collapsed })}
        </Button>
      )}
      <TaskDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
        task={dialog.task}
        preset={{ link: record }}
        toasterId={toasterId}
      />
    </section>
  )
}
