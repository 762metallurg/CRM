import { createFileRoute } from '@tanstack/react-router'
import { TodayPage } from '../../features/today/TodayPage.tsx'

export const Route = createFileRoute('/_app/')({
  validateSearch: (search: Record<string, unknown>): { who?: 'all' } => ({
    who: search.who === 'all' ? 'all' : undefined,
  }),
  component: TodayPage,
})
