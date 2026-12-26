import { createFileRoute } from '@tanstack/react-router'
import { InvitePage } from '../features/team/InvitePage.tsx'
import { keepInvite } from '../lib/pending-invite.ts'

export const Route = createFileRoute('/invite')({
  beforeLoad({ location }) {
    // The token is after the #, which the browser never sends anywhere. Taken out of the address at once.
    if (!location.hash) return
    keepInvite(location.hash)
    window.history.replaceState(window.history.state, '', '/invite')
  },
  component: InvitePage,
})
