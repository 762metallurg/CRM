import { createFileRoute } from '@tanstack/react-router'
import { TasksPage } from '../../features/tasks/TasksPage.tsx'
import { textParam } from '../../lib/search-params.ts'

/** The view and its filters live in the URL. Anything left out has its usual value. */
export interface TasksSearch {
  view?: 'calendar'
  who?: 'all'
  state?: 'open' | 'done' | 'all'
  span?: 'week'
  /** The selected day, which also says which month or week is shown. */
  day?: string
}

const dayParam = (value: unknown) => {
  const text = textParam(value)
  if (!text || !/^(19|20)\d\d-\d\d-\d\d$/.test(text)) return undefined
  const time = Date.parse(`${text}T00:00:00Z`)
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text) ? text : undefined
}

export const Route = createFileRoute('/_app/tasks')({
  validateSearch: (search: Record<string, unknown>): TasksSearch => ({
    view: search.view === 'calendar' ? 'calendar' : undefined,
    who: search.who === 'all' ? 'all' : undefined,
    state: (['open', 'done', 'all'] as const).find((state) => state === search.state),
    span: search.span === 'week' ? 'week' : undefined,
    day: dayParam(search.day),
  }),
  component: TasksPage,
})
