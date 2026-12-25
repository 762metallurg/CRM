import { isEmail, isPhone } from '@nytka/shared/text'
import { useMutation, useQuery } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { FormDialog } from '../../components/FormDialog.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Field } from '../../components/ui/field.tsx'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { trpc } from '../../lib/trpc.ts'

const blank = { name: '', phone: '', email: '', company: '' }

function useDebounced<T>(value: T, delay = 300) {
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), delay)
    return () => clearTimeout(timer)
  }, [value, delay])
  return settled
}

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Fills in the name, when opened from a search that found nothing. */
  suggestedName?: string
}

export function NewContactDialog({ open, onOpenChange, suggestedName }: Props) {
  const { t } = useTranslation()
  const openRecord = useOpenRecord()
  const companyListId = useId()
  // Lives here rather than in the form, so closing the dialog does not lose what was typed.
  const [draft, setDraft] = useState(blank)
  const [submitted, setSubmitted] = useState(false)
  const create = useMutation(trpc.contacts.create.mutationOptions())

  useEffect(() => {
    if (open && suggestedName) setDraft((d) => ({ ...d, name: suggestedName }))
  }, [open, suggestedName])

  const phone = useDebounced(draft.phone.trim())
  const email = useDebounced(draft.email.trim())
  // Asked separately so each warning can sit under the field it is about.
  const samePhone = useQuery(trpc.contacts.duplicates.queryOptions({ phone }, { enabled: open && phone.length >= 7 }))
    .data?.[0]
  const sameEmail = useQuery(trpc.contacts.duplicates.queryOptions({ email }, { enabled: open && email.includes('@') }))
    .data?.[0]
  const companyQuery = useDebounced(draft.company.trim())
  const companies = useQuery(
    trpc.companies.list.queryOptions({ q: companyQuery, limit: 8 }, { enabled: open && companyQuery.length > 0 }),
  )

  const field = (key: keyof typeof blank) => ({
    value: draft[key],
    maxLength: 200,
    onChange: (event: { target: { value: string } }) => setDraft((d) => ({ ...d, [key]: event.target.value })),
  })

  function discard() {
    setDraft(blank)
    setSubmitted(false)
    create.reset()
  }

  const nameError = submitted && !draft.name.trim() ? t('contacts.form.nameRequired') : undefined
  const emailError =
    submitted && draft.email.trim() && !isEmail(draft.email.trim()) ? t('contacts.form.emailInvalid') : undefined
  const phoneError =
    submitted && draft.phone.trim() && !isPhone(draft.phone.trim()) ? t('contacts.form.phoneInvalid') : undefined

  function duplicate(match: { id: string; name: string } | undefined, typed: string, message: string) {
    return (
      // Present before the warning is, so that screen readers announce it.
      <div role="status" className="-mt-1 empty:-mt-3">
        {match && typed && (
          <div className="flex items-center gap-2 rounded-lg bg-warning-soft px-3 py-1 text-sm text-warning">
            <TriangleAlert size={16} aria-hidden className="shrink-0" />
            <p className="mr-auto">{message}</p>
            <Button
              variant="link"
              size="sm"
              className="px-0"
              aria-label={t('contacts.form.openExisting', { name: match.name })}
              onClick={() => {
                onOpenChange(false)
                void openRecord({ contactId: match.id })
              }}
            >
              {t('contacts.form.open')}
            </Button>
          </div>
        )}
      </div>
    )
  }

  function submit() {
    setSubmitted(true)
    const channels = (['phone', 'email'] as const)
      .map((kind) => ({ kind, value: draft[kind].trim() }))
      .filter((channel) => channel.value)
    const name = draft.name.trim()
    const email = draft.email.trim()
    const phone = draft.phone.trim()
    if (!name || (email && !isEmail(email)) || (phone && !isPhone(phone))) return
    create.mutate(
      { name, companyName: draft.company.trim() || undefined, channels },
      {
        onSuccess() {
          discard()
          onOpenChange(false)
          toast.success(t('contacts.form.created', { name }))
          void invalidateRecords()
        },
      },
    )
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('contacts.addTitle')}
      submit={t(samePhone || sameEmail ? 'contacts.form.saveAnyway' : 'contacts.form.save')}
      cancel={t('contacts.form.cancel')}
      close={t('contacts.form.close')}
      onCancel={() => {
        discard()
        onOpenChange(false)
      }}
      onSubmit={submit}
      busy={create.isPending}
      error={
        nameError || emailError || phoneError
          ? t('contacts.form.invalid')
          : create.isError
            ? t('contacts.form.failed')
            : undefined
      }
    >
      <Field label={t('contacts.form.name')} {...field('name')} error={nameError} required autoComplete="off" />
      <Field
        label={t('contacts.form.phone')}
        type="tel"
        {...field('phone')}
        error={phoneError}
        data-warning={samePhone && phone ? true : undefined}
        autoComplete="off"
      />
      {duplicate(samePhone, phone, t('contacts.form.duplicatePhone', { name: samePhone?.name }))}
      <Field
        label={t('contacts.form.email')}
        type="email"
        {...field('email')}
        error={emailError}
        data-warning={sameEmail && email ? true : undefined}
        autoComplete="off"
      />
      {duplicate(sameEmail, email, t('contacts.form.duplicateEmail', { name: sameEmail?.name }))}
      <Field
        label={t('contacts.form.company')}
        hint={t('contacts.form.companyHint')}
        {...field('company')}
        list={companyListId}
        autoComplete="off"
      />
      <datalist id={companyListId}>
        {companies.data?.items.map((company) => (
          <option key={company.id} value={company.name} />
        ))}
      </datalist>
    </FormDialog>
  )
}
