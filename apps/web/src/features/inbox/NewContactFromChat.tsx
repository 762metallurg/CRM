import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { FormDialog } from '../../components/FormDialog.tsx'
import { Field } from '../../components/ui/field.tsx'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { trpc } from '../../lib/trpc.ts'
import type { Conversation } from './data.ts'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  chat: Conversation
}

/** A contact from an unknown sender, linked to the chat at once. */
export function NewContactFromChat({ open, onOpenChange, chat }: Props) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState({ name: chat.name, companyName: '' })
  const [submitted, setSubmitted] = useState(false)
  const create = useMutation(trpc.conversations.createContact.mutationOptions())
  const name = draft.name.trim()
  const nameError = submitted && !name ? t('inbox.form.nameRequired') : undefined

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('inbox.form.title')}
      submit={t('inbox.form.save')}
      cancel={t('inbox.form.cancel')}
      close={t('inbox.form.close')}
      busy={create.isPending}
      error={nameError ?? (create.isError ? t('inbox.context.failed') : undefined)}
      onCancel={() => {
        setDraft({ name: chat.name, companyName: '' })
        setSubmitted(false)
        onOpenChange(false)
      }}
      onSubmit={() => {
        setSubmitted(true)
        if (!name) return
        create.mutate(
          { conversationId: chat.id, name, companyName: draft.companyName.trim() || undefined },
          {
            onSuccess() {
              onOpenChange(false)
              toast.success(t('inbox.form.created', { name }))
              void invalidateRecords()
            },
          },
        )
      }}
    >
      <Field
        label={t('inbox.form.name')}
        value={draft.name}
        error={nameError}
        required
        maxLength={200}
        autoComplete="off"
        onChange={(event) => setDraft((d) => ({ ...d, name: event.target.value }))}
      />
      <Field
        label={t('inbox.form.company')}
        value={draft.companyName}
        maxLength={200}
        autoComplete="off"
        onChange={(event) => setDraft((d) => ({ ...d, companyName: event.target.value }))}
      />
    </FormDialog>
  )
}
