import { useMutation } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { FormDialog } from '../../components/FormDialog.tsx'
import { Field } from '../../components/ui/field.tsx'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { trpc } from '../../lib/trpc.ts'

const blank = { name: '', domain: '', phone: '' }

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Fills in the name, when opened from a search that found nothing. */
  suggestedName?: string
}

export function NewCompanyDialog({ open, onOpenChange, suggestedName }: Props) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState(blank)
  const [submitted, setSubmitted] = useState(false)
  const create = useMutation(trpc.companies.create.mutationOptions())
  const nameError = submitted && !draft.name.trim() ? t('companies.form.nameRequired') : undefined

  useEffect(() => {
    if (open && suggestedName) setDraft((d) => ({ ...d, name: suggestedName }))
  }, [open, suggestedName])

  const field = (key: keyof typeof blank) => ({
    value: draft[key],
    maxLength: 200,
    autoComplete: 'off',
    onChange: (event: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: event.target.value })),
  })

  function discard() {
    setDraft(blank)
    setSubmitted(false)
    create.reset()
  }

  function submit() {
    setSubmitted(true)
    const name = draft.name.trim()
    if (!name) return
    create.mutate(
      { name, domain: draft.domain.trim() || undefined, phone: draft.phone.trim() || undefined },
      {
        onSuccess() {
          discard()
          onOpenChange(false)
          toast.success(t('companies.form.created', { name }))
          void invalidateRecords()
        },
      },
    )
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('companies.addTitle')}
      submit={t('companies.form.save')}
      cancel={t('companies.form.cancel')}
      close={t('companies.form.close')}
      onCancel={() => {
        discard()
        onOpenChange(false)
      }}
      onSubmit={submit}
      busy={create.isPending}
      error={nameError ?? (create.isError ? t('companies.form.failed') : undefined)}
    >
      <Field label={t('companies.form.name')} {...field('name')} error={nameError} required />
      <Field label={t('companies.form.domain')} {...field('domain')} />
      <Field label={t('companies.form.phone')} type="tel" {...field('phone')} />
    </FormDialog>
  )
}
