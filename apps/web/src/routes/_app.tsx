import { createFileRoute, Outlet, redirect } from '@tanstack/react-router'
import { AppShell } from '../components/AppShell.tsx'
import { isUnauthorized, queryClient, trpc } from '../lib/trpc.ts'

export const Route = createFileRoute('/_app')({
  async beforeLoad() {
    try {
      await queryClient.ensureQueryData(trpc.identity.me.queryOptions())
    } catch (error) {
      if (isUnauthorized(error)) throw redirect({ to: '/login' })
      throw error
    }
  },
  component: () => (
    <AppShell>
      <Outlet />
    </AppShell>
  ),
})
