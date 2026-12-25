import type { RecordRef } from '@nytka/shared'
import { useNavigate } from '@tanstack/react-router'

/** Which record the side panel shows lives in the URL, so it survives reload and can be shared. */
export interface RecordSearch {
  contact?: string
  company?: string
}

export function useOpenRecord() {
  const navigate = useNavigate()
  return (record: RecordRef | null) =>
    navigate({
      to: '.',
      search: (previous: Record<string, unknown>) => ({
        ...previous,
        contact: record && 'contactId' in record ? record.contactId : undefined,
        company: record && 'companyId' in record ? record.companyId : undefined,
      }),
      resetScroll: false,
    })
}
