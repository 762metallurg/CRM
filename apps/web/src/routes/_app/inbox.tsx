import { createFileRoute } from '@tanstack/react-router'
import InboxPage from '../../features/inbox/InboxPage.tsx'
import { idParam } from '../../lib/search-params.ts'

/** The filter and the open chat live in the URL. */
export interface InboxSearch {
  filter?: 'unanswered'
  chat?: string
}

export const Route = createFileRoute('/_app/inbox')({
  validateSearch: (search: Record<string, unknown>): InboxSearch => ({
    filter: search.filter === 'unanswered' ? 'unanswered' : undefined,
    chat: idParam(search.chat),
  }),
  component: InboxPage,
})
