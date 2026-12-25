import type { TimelineRecord } from '@nytka/shared'
import { useNavigate } from '@tanstack/react-router'

/** Which record the side panel shows lives in the URL, so it survives reload and can be shared. */
export interface RecordSearch {
  contact?: string
  company?: string
  deal?: string
}

export function useOpenRecord() {
  const navigate = useNavigate()
  return (record: TimelineRecord | null) =>
    navigate({
      to: '.',
      search: (previous: Record<string, unknown>) => ({
        ...previous,
        contact: record && 'contactId' in record ? record.contactId : undefined,
        company: record && 'companyId' in record ? record.companyId : undefined,
        deal: record && 'dealId' in record ? record.dealId : undefined,
      }),
      resetScroll: false,
    })
}
