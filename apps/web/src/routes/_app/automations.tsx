import { createFileRoute } from '@tanstack/react-router'
import { AutomationsPage } from '../../features/automations/AutomationsPage.tsx'
import { idParam } from '../../lib/search-params.ts'

/** The rule being edited lives in the URL; `new` for one not saved yet. */
export const Route = createFileRoute('/_app/automations')({
  validateSearch: (search: Record<string, unknown>): { rule?: string } => ({
    rule: search.rule === 'new' ? 'new' : idParam(search.rule),
  }),
  component: AutomationsPage,
})
