import type { TimelineRecord } from '@nytka/shared'
import type { Locale } from '@nytka/shared/constants'
import { type InfiniteData, type QueryKey, useMutation } from '@tanstack/react-query'
import type { inferOutput } from '@trpc/tanstack-react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { undoToast } from '../../components/undo-toast.ts'
import { timeOf, toInstant } from '../../lib/due.ts'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { queryClient, trpc } from '../../lib/trpc.ts'
import { formatDay } from './format.ts'

export type Task = inferOutput<typeof trpc.tasks.get>
type Page = { items: Task[] }

/** What a new task starts with. */
export interface TaskPreset {
  day?: string
  time?: string
  link?: TimelineRecord
}

/** Every cached task list, whether it is read in pages or at once. */
function editLists(edit: (items: Task[]) => Task[]) {
  const page = (data: Page) => ({ ...data, items: edit(data.items) })
  queryClient.setQueriesData<Page | InfiniteData<Page>>(trpc.tasks.list.pathFilter(), (data) =>
    !data ? data : 'pages' in data ? { ...data, pages: data.pages.map(page) } : page(data),
  )
}

const editTask = (id: string, changes: Partial<Task>) =>
  editLists((items) => items.map((item) => (item.id === id ? { ...item, ...changes } : item)))

/** Shows the change at once and takes it back if the server refuses it. */
function optimistic<Input>(apply: (input: Input) => void) {
  return {
    async onMutate(input: Input) {
      await queryClient.cancelQueries(trpc.tasks.list.pathFilter())
      const previous = queryClient.getQueriesData(trpc.tasks.list.pathFilter())
      apply(input)
      return { previous }
    },
    onError(_error: unknown, _input: Input, context: { previous: [QueryKey, unknown][] } | undefined) {
      for (const [key, data] of context?.previous ?? []) queryClient.setQueryData(key, data)
    },
    onSettled() {
      // With more changes still on the way, a refetch now would briefly undo them on screen.
      if (queryClient.isMutating() <= 1) void invalidateRecords()
    },
  }
}

/** One queue, so that an Undo can never overtake the change it takes back. */
const scope = { id: 'tasks' }

/** Ticking, moving and deleting, each applied at once and offered back with Undo. */
export function useTaskActions(toasterId?: string) {
  const { t, i18n } = useTranslation()
  const setDone = useMutation({
    ...trpc.tasks.setDone.mutationOptions(
      optimistic<{ id: string; done: boolean }>(({ id, done }) =>
        editTask(id, { doneAt: done ? new Date().toISOString() : null }),
      ),
    ),
    scope,
  })
  const update = useMutation({
    ...trpc.tasks.update.mutationOptions(
      optimistic<{ id: string; due?: { on: string; at?: string | null } | null }>(({ id, due }) =>
        editTask(id, { dueOn: due?.on ?? null, dueAt: due?.at ?? null }),
      ),
    ),
    scope,
  })
  const remove = useMutation({
    ...trpc.tasks.delete.mutationOptions(
      optimistic<{ ids: string[] }>(({ ids }) => editLists((items) => items.filter((i) => !ids.includes(i.id)))),
    ),
    scope,
  })
  const restore = useMutation({ ...trpc.tasks.restore.mutationOptions(optimistic<{ ids: string[] }>(() => {})), scope })

  /** Says what happened straight away; the Undo waits in the queue behind the change itself. */
  function announce(message: string, id: string, change: Promise<unknown>, run: () => Promise<unknown>) {
    const failed = t('tasks.actionFailed')
    undoToast(message, { id, toasterId, undo: t('tasks.undo'), failed, run })
    change.catch(() => {
      toast.dismiss(id)
      toast.error(failed, { toasterId })
    })
  }

  return {
    toggle(task: Task) {
      const done = !task.doneAt
      const change = setDone.mutateAsync({ id: task.id, done })
      announce(
        t(done ? 'tasks.completed' : 'tasks.reopened', { title: task.title }),
        `task-done-${task.id}`,
        change,
        () => setDone.mutateAsync({ id: task.id, done: !done }),
      )
    },
    /** `time` is kept when left out, and dropped when null. Resolves once the server has answered. */
    move(task: Task, day: string, time?: string | null) {
      const clock = time === undefined ? task.dueAt && timeOf(task.dueAt) : time
      const due = { on: day, at: clock ? toInstant(day, clock) : null }
      if (due.on === task.dueOn && due.at === task.dueAt) return Promise.resolve(false)
      const before = task.dueOn ? { on: task.dueOn, at: task.dueAt } : null
      const change = update.mutateAsync({ id: task.id, due })
      const date = formatDay(day, i18n.language as Locale, { day: 'numeric', month: 'long' })
      announce(
        t('tasks.moved', { title: task.title, date: clock ? `${date}, ${clock}` : date }),
        `task-move-${task.id}`,
        change,
        () => update.mutateAsync({ id: task.id, due: before }),
      )
      return change.then(
        () => true,
        () => false,
      )
    },
    remove(task: Task) {
      const change = remove.mutateAsync({ ids: [task.id] })
      announce(t('tasks.deleted', { title: task.title }), `task-delete-${task.id}`, change, () =>
        restore.mutateAsync({ ids: [task.id] }),
      )
    },
  }
}

export type TaskActions = ReturnType<typeof useTaskActions>
