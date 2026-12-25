import type { TimelineRecord } from '@nytka/shared'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { toasterId } from '../../lib/toaster.ts'
import { trpc } from '../../lib/trpc.ts'
import { dealChanges } from '../deals/actions.ts'
import { undoDuration } from './data.ts'

/** Deletes the open record and closes the panel; Undo brings both back. */
export function useDeleteRecord(record: TimelineRecord, onClose: () => void) {
  const { t } = useTranslation()
  const openRecord = useOpenRecord()
  const { router, id, deleted } =
    'contactId' in record
      ? { router: trpc.contacts, id: record.contactId, deleted: 'record.contactDeleted' as const }
      : 'companyId' in record
        ? { router: trpc.companies, id: record.companyId, deleted: 'record.companyDeleted' as const }
        : { router: trpc.deals, id: record.dealId, deleted: 'deals.panel.deleted' as const }
  // A deal is deleted only after the moves and closes still on their way: they need it alive.
  const scope = 'dealId' in record ? { id: dealChanges } : undefined
  const remove = useMutation({ ...router.delete.mutationOptions(), scope })
  const restore = useMutation({ ...router.restore.mutationOptions(), scope })

  async function undo() {
    try {
      await restore.mutateAsync({ ids: [id] })
      await invalidateRecords()
      await openRecord(record)
    } catch {
      toast.error(t('record.restoreFailed'))
    }
  }

  return async () => {
    if (remove.isPending) return
    try {
      await remove.mutateAsync({ ids: [id] })
    } catch {
      toast.error(t('record.deleteFailed'), { toasterId })
      return
    }
    // The panel is gone by the time this shows, so it goes to the app's own toaster.
    onClose()
    toast(t(deleted), {
      duration: undoDuration,
      action: { label: t('record.undo'), onClick: () => void undo() },
    })
    void invalidateRecords()
  }
}
