import { type ContactSort, contactSorts } from '@nytka/shared/constants'
import { createFileRoute } from '@tanstack/react-router'
import { ContactsPage } from '../../features/contacts/ContactsPage.tsx'
import { idListParam, textParam } from '../../lib/search-params.ts'

/** Filters and sort live in the URL. */
export interface ContactsSearch {
  q?: string
  sort?: ContactSort
  owner?: string
  /** Only contacts with activity in this many days. */
  active?: number
}

export const Route = createFileRoute('/_app/contacts')({
  validateSearch: (search: Record<string, unknown>): ContactsSearch => ({
    q: textParam(search.q),
    sort: contactSorts.find((s) => s === search.sort),
    owner: idListParam(search.owner),
    active: typeof search.active === 'number' && search.active > 0 ? search.active : undefined,
  }),
  component: ContactsPage,
})
