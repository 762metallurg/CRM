import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FormDialog } from '../../components/FormDialog.tsx'
import type { Stage } from './data.ts'
import { inputClass } from './EditField.tsx'

interface Props {
  stage: Stage
  /** The other stages of the pipeline, where its deals can go. */
  others: Stage[]
  onClose: () => void
  onDelete: (input: { id: string; moveToStageId?: string }) => void
}

/** A deleted stage cannot be brought back, so this one deletion asks first. */
export function DeleteStageDialog({ stage, others, onClose, onDelete }: Props) {
  const { t } = useTranslation()
  const [chosen, setChosen] = useState<string>()
  const target = others.find((s) => s.id === chosen) ?? others[0]
  const hasDeals = stage.dealCount > 0

  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('pipeline.deleteStageTitle', { name: stage.name })}
      submit={t('pipeline.deleteStage')}
      cancel={t('pipeline.cancel')}
      close={t('pipeline.close')}
      onCancel={onClose}
      onSubmit={() => {
        onDelete({ id: stage.id, moveToStageId: hasDeals ? target?.id : undefined })
        onClose()
      }}
      busy={false}
    >
      {hasDeals && (
        <label className="flex flex-col gap-1.5 text-sm">
          {t('pipeline.moveDeals', { count: stage.dealCount })}
          <select className={inputClass} value={target?.id} onChange={(event) => setChosen(event.target.value)}>
            {others.map((other) => (
              <option key={other.id} value={other.id}>
                {other.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <p className="text-sm text-muted">{t('pipeline.deleteStageBody')}</p>
    </FormDialog>
  )
}
