import type { RecordRef } from '@nytka/shared'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { trpc } from '../../lib/trpc.ts'
import { toasterId, undoDuration } from './data.ts'

/** Deletes the open record and closes the panel; Undo brings both back. */
export function useDeleteRecord(record: RecordRef, onClose: () => void) {
  const { t } = useTranslation()
  const openRecord = useOpenRecord()
  const router = 'contactId' in record ? trpc.contacts : trpc.companies
  const id = 'contactId' in record ? record.contactId : record.companyId
  const remove = useMutation(router.delete.mutationOptions())
  const restore = useMutation(router.restore.mutationOptions())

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
    toast('contactId' in record ? t('record.contactDeleted') : t('record.companyDeleted'), {
      duration: undoDuration,
      action: { label: t('record.undo'), onClick: () => void undo() },
    })
    void invalidateRecords()
  }
}
