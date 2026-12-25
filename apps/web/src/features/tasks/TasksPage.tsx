import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { lazy, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { ChoiceChip } from '../../components/FilterChip.tsx'
import { PageTitle } from '../../components/Page.tsx'
import { Loading } from '../../components/Status.tsx'
import { Button } from '../../components/ui/button.tsx'
import { dayOf } from '../../lib/due.ts'
import { useDocumentTitle } from '../../lib/title.ts'
import { trpc } from '../../lib/trpc.ts'
import type { Task, TaskPreset } from './data.ts'
import { Segmented } from './Segmented.tsx'
import { TaskDialog } from './TaskDialog.tsx'
import { TaskList, type TaskState } from './TaskList.tsx'

// With its drag and drop, loaded only when the calendar is shown.
const Calendar = lazy(() => import('./calendar/Calendar.tsx'))

const route = getRouteApi('/_app/tasks')

export function TasksPage() {
  const { t } = useTranslation()
  useDocumentTitle(t('nav.tasks'))
  const navigate = route.useNavigate()
  const search = route.useSearch()
  const view = search.view ?? 'list'
  const who = search.who ?? 'mine'
  // A list starts with what is left to do; a calendar also shows what was done.
  const state: TaskState = search.state ?? (view === 'list' ? 'open' : 'all')
  const day = search.day ?? dayOf()
  const [dialog, setDialog] = useState<{ open: boolean; task?: Task; preset?: TaskPreset }>({ open: false })

  const me = useQuery(trpc.identity.me.queryOptions()).data?.user
  const assigneeId = who === 'mine' ? me?.id : undefined
  const ready = who === 'all' || !!me

  const set = (changes: Partial<typeof search>) =>
    void navigate({ search: (previous) => ({ ...previous, ...changes }), replace: true, resetScroll: false })
  const add = (preset?: TaskPreset) => setDialog({ open: true, preset })
  const edit = (task: Task) => setDialog({ open: true, task })

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <PageTitle>{t('nav.tasks')}</PageTitle>
        </div>
        {/* On a phone the switch gets its own line, under the title and the add button. */}
        <div className="max-sm:order-last max-sm:w-full">
          <Segmented
            label={t('tasks.view.label')}
            value={view}
            options={[
              { value: 'list', label: t('tasks.view.list') },
              { value: 'calendar', label: t('tasks.view.calendar') },
            ]}
            onChange={(value) => set({ view: value === 'calendar' ? value : undefined })}
          />
        </div>
        <Button onClick={() => add(view === 'calendar' ? { day } : undefined)}>
          <Plus size={16} aria-hidden />
          <span className="sr-only sm:not-sr-only">{t('tasks.add')}</span>
        </Button>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Segmented
          label={t('tasks.who.label')}
          value={who}
          options={[
            { value: 'mine', label: t('tasks.who.mine') },
            { value: 'all', label: t('tasks.who.all') },
          ]}
          onChange={(value) => set({ who: value === 'all' ? value : undefined })}
        />
        <fieldset className="flex flex-wrap gap-2">
          <legend className="sr-only">{t('tasks.state.label')}</legend>
          {(['open', 'done', 'all'] as const).map((value) => (
            <ChoiceChip key={value} selected={state === value} onClick={() => set({ state: value })}>
              {t(`tasks.state.${value}`)}
            </ChoiceChip>
          ))}
        </fieldset>
      </div>

      {view === 'list' ? (
        <TaskList state={state} assigneeId={assigneeId} ready={ready} onEdit={edit} onAdd={() => add()} />
      ) : (
        <Suspense fallback={<Loading />}>
          <Calendar
            day={day}
            span={search.span ?? 'month'}
            state={state}
            assigneeId={assigneeId}
            ready={ready}
            onDay={(value) => set({ day: value })}
            onSpan={(value) => set({ span: value === 'week' ? value : undefined })}
            onEdit={edit}
            onAdd={add}
          />
        </Suspense>
      )}
      <TaskDialog
        open={dialog.open}
        onOpenChange={(open) => setDialog((d) => ({ ...d, open }))}
        task={dialog.task}
        preset={dialog.preset}
      />
    </>
  )
}
