import { currencies } from '@nytka/shared/constants'
import { createFileRoute } from '@tanstack/react-router'
import { ReportsPage, type ReportsSearch } from '../../features/reports/ReportsPage.tsx'
import { idParam, textParam } from '../../lib/search-params.ts'

/** Pipeline, month and currency live in the URL. */
export const Route = createFileRoute('/_app/reports')({
  validateSearch: (search: Record<string, unknown>): ReportsSearch => ({
    pipeline: idParam(search.pipeline),
    month: textParam(search.month)?.match(/^20\d\d-(0[1-9]|1[0-2])$/)?.[0],
    currency: currencies.find((c) => c === search.currency),
  }),
  component: ReportsPage,
})
