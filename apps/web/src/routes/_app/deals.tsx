import { dealSorts, dealStatuses } from '@nytka/shared/constants'
import { createFileRoute } from '@tanstack/react-router'
import { DealsPage, type DealsSearch } from '../../features/deals/DealsPage.tsx'
import { idListParam, idParam } from '../../lib/search-params.ts'

/** View, pipeline, filters and sort live in the URL. */
export const Route = createFileRoute('/_app/deals')({
  validateSearch: (search: Record<string, unknown>): DealsSearch => ({
    view: search.view === 'table' ? 'table' : undefined,
    pipeline: idParam(search.pipeline),
    owner: idListParam(search.owner),
    stage: idParam(search.stage),
    status: [...dealStatuses, 'all' as const].find((s) => s === search.status),
    sort: dealSorts.find((s) => s === search.sort),
  }),
  component: DealsPage,
})
