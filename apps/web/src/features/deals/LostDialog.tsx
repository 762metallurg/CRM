import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FormDialog } from '../../components/FormDialog.tsx'
import { Field } from '../../components/ui/field.tsx'

/** Asks why a deal was lost. The reason is optional. Mounted only while asking. */
export function LostDialog({ onClose, onConfirm }: { onClose: () => void; onConfirm: (reason?: string) => void }) {
  const { t } = useTranslation()
  const [reason, setReason] = useState('')
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('deals.lostTitle')}
      submit={t('deals.lostSubmit')}
      cancel={t('deals.cancel')}
      close={t('deals.close')}
      onCancel={onClose}
      onSubmit={() => {
        onClose()
        onConfirm(reason.trim() || undefined)
      }}
      busy={false}
    >
      <Field
        label={t('deals.lostReason')}
        value={reason}
        maxLength={500}
        autoComplete="off"
        onChange={(event) => setReason(event.target.value)}
      />
    </FormDialog>
  )
}
