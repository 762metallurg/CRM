import { useQuery } from '@tanstack/react-query'
import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { lazy, Suspense, useEffect } from 'react'
import { AppShell } from '../components/AppShell.tsx'
import { useLiveUpdates } from '../lib/live.ts'
import { pendingInvite } from '../lib/pending-invite.ts'
import { type RecordSearch, useOpenRecord } from '../lib/record.ts'
import { idParam } from '../lib/search-params.ts'
import { useSessionEnded } from '../lib/session.ts'
import { isUnauthorized, queryClient, trpc } from '../lib/trpc.ts'

// Loaded only when a record is opened, to keep the first screen small.
const RecordPanel = lazy(() => import('../features/record/RecordPanel.tsx'))
// Fetched ahead of need: the moment it is needed may be one when nothing can be fetched.
const sessionDialog = () => import('../features/session/SessionDialog.tsx')
const SessionDialog = lazy(sessionDialog)

export const Route = createFileRoute('/_app')({
  validateSearch: (search: Record<string, unknown>): RecordSearch => ({
    contact: idParam(search.contact),
    company: idParam(search.company),
    deal: idParam(search.deal),
  }),
  async beforeLoad() {
    try {
      await queryClient.ensureQueryData(trpc.identity.me.queryOptions())
    } catch (error) {
      if (isUnauthorized(error)) throw redirect({ to: '/login' })
      throw error
    }
    // Signed in by whatever way, with an invitation still to answer.
    if (pendingInvite()) throw redirect({ to: '/invite' })
  },
  component: Layout,
})

function Layout() {
  const { contact, company, deal } = Route.useSearch()
  const openRecord = useOpenRecord()
  useLiveUpdates()
  // Watched for as long as the app is open: an unwatched answer is dropped after a while, and without it an ended
  // session is not told apart from never having signed in.
  useQuery(trpc.identity.me.queryOptions())
  const sessionEnded = useSessionEnded()
  useEffect(() => void sessionDialog().catch(() => {}), [])
  const record = contact ? { contactId: contact } : company ? { companyId: company } : deal ? { dealId: deal } : null
  return (
    <AppShell>
      <Outlet />
      {record && (
        <Suspense>
          <RecordPanel record={record} onClose={() => void openRecord(null)} />
        </Suspense>
      )}
      {sessionEnded && (
        <Suspense>
          <SessionDialog />
        </Suspense>
      )}
    </AppShell>
  )
}
