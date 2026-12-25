import { useMutation } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { FormDialog } from '../../components/FormDialog.tsx'
import { Field } from '../../components/ui/field.tsx'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { trpc } from '../../lib/trpc.ts'
import { useDefaultPipeline, useErrorText } from './data.ts'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  onCreated: (id: string) => void
}

export function NewPipelineDialog({ open, onOpenChange, onCreated }: Props) {
  const { t } = useTranslation()
  const errorText = useErrorText()
  const defaults = useDefaultPipeline()
  // Lives here rather than in the form, so closing the dialog does not lose what was typed.
  const [name, setName] = useState('')
  const [submitted, setSubmitted] = useState(false)
  // Held until the dialog closes: the request is done before the list is, and Enter must not add a second one.
  const saving = useRef(false)
  const [busy, setBusy] = useState(false)
  const create = useMutation(trpc.pipelines.create.mutationOptions())

  function discard() {
    setName('')
    setSubmitted(false)
    create.reset()
  }

  function hold(value: boolean) {
    saving.current = value
    setBusy(value)
  }

  async function submit() {
    setSubmitted(true)
    if (saving.current || !name.trim()) return
    hold(true)
    try {
      const { id } = await create.mutateAsync({ name: name.trim(), stages: defaults().stages })
      // Loaded first, so that the new pipeline is there to be shown.
      await invalidateRecords()
      discard()
      onOpenChange(false)
      onCreated(id)
    } catch {
      // The dialog shows what went wrong.
    } finally {
      hold(false)
    }
  }

  const nameError = submitted && !name.trim() ? t('pipeline.nameRequired') : undefined

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('pipeline.addTitle')}
      submit={t('pipeline.create')}
      cancel={t('pipeline.cancel')}
      close={t('pipeline.close')}
      onCancel={() => {
        discard()
        onOpenChange(false)
      }}
      onSubmit={() => void submit()}
      busy={busy}
      error={create.isError ? errorText(create.error) : undefined}
    >
      <Field
        label={t('pipeline.name')}
        hint={t('pipeline.addHint')}
        value={name}
        onChange={(event) => setName(event.target.value)}
        error={nameError}
        maxLength={100}
        required
        autoComplete="off"
      />
    </FormDialog>
  )
}
