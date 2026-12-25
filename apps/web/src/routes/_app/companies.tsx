import { createFileRoute } from '@tanstack/react-router'
import { CompaniesPage } from '../../features/companies/CompaniesPage.tsx'
import { textParam } from '../../lib/search-params.ts'

export const Route = createFileRoute('/_app/companies')({
  validateSearch: (search: Record<string, unknown>): { q?: string } => ({ q: textParam(search.q) }),
  component: CompaniesPage,
})
