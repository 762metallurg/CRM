import { createFileRoute } from '@tanstack/react-router'
import { ComingSoon } from '../../components/Page.tsx'
import { idParam } from '../../lib/search-params.ts'

export const Route = createFileRoute('/_app/inbox')({
  /** `chat` is the open conversation, so it can be linked to. */
  validateSearch: (search: Record<string, unknown>): { chat?: string } => ({ chat: idParam(search.chat) }),
  component: () => <ComingSoon section="inbox" />,
})
