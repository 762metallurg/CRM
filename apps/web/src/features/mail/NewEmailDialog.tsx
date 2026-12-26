import { emailSendSchema } from '@nytka/shared'
import { maxEmailLength, maxEmailSubjectLength } from '@nytka/shared/constants'
import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { FormDialog } from '../../components/FormDialog.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Field } from '../../components/ui/field.tsx'
import { queryClient, trpc } from '../../lib/trpc.ts'
import { ContactPicker } from '../deals/ContactPicker.tsx'
import { useMailbox } from '../integrations/data.ts'

interface Draft {
  to: string
  subject: string
  text: string
  /** Kept while the letter is unchanged, so that trying again cannot send it twice. */
  clientKey: string
  /** What was last sent under `clientKey`: recipient and content. */
  tried?: string
}

const empty = (): Draft => ({ to: '', subject: '', text: '', clientKey: crypto.randomUUID() })
/** What was typed and not sent, by the contact it was opened for. */
const drafts = new Map<string, Draft>()

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Who it is to; without it the form asks. */
  contactId: string | undefined
}

export function NewEmailDialog(props: Props) {
  // A letter started for one contact never turns up addressed to another.
  return <EmailForm key={props.contactId ?? ''} {...props} />
}

/** Why the server would not take it. */
const refusal = (code: string) =>
  code === 'DISCONNECTED'
    ? 'disconnected'
    : code === 'INVALID_TOKEN'
      ? 'reconnect'
      : code === 'UNKNOWN_ADDRESS'
        ? 'unknownAddress'
        : 'failed'

function EmailForm({ open, onOpenChange, contactId }: Props) {
  const { t } = useTranslation()
  const id = useId()
  const draftKey = contactId ?? ''
  const [draft, setDraft] = useState(() => drafts.get(draftKey) ?? empty())
  const [picked, setPicked] = useState<string>()
  const [submitted, setSubmitted] = useState(false)
  const mailbox = useMailbox()
  const blocked = mailbox.problem
  const send = useMutation(trpc.email.send.mutationOptions({ networkMode: 'always' }))

  const recipient = contactId ?? picked
  const contact = useQuery(trpc.contacts.get.queryOptions({ id: recipient ?? '' }, { enabled: !!recipient })).data
  const addresses = contact?.channels.filter((c) => c.kind === 'email').map((c) => c.value) ?? []
  const to = addresses.includes(draft.to) ? draft.to : (addresses[0] ?? '')

  const subject = useRef<HTMLDivElement>(null)
  useEffect(() => {
    // The picker that had the focus is gone.
    if (picked) subject.current?.querySelector('input')?.focus()
  }, [picked])

  const change = (changes: Partial<Draft>) => {
    const next = { ...draft, ...changes }
    if (send.isError) send.reset()
    drafts.set(draftKey, next)
    setDraft(next)
  }

  const pick = (chosen: string | undefined) => {
    // The failure was about the letter to whoever was chosen before.
    send.reset()
    setSubmitted(false)
    setPicked(chosen)
  }

  const clear = () => {
    drafts.delete(draftKey)
    setDraft(empty())
    setPicked(undefined)
    setSubmitted(false)
    send.reset()
    onOpenChange(false)
  }

  const subjectError = submitted && !draft.subject.trim() ? t('mail.needsSubject') : undefined
  const textError = submitted && !draft.text.trim() ? t('mail.needsText') : undefined
  const problem = blocked
    ? t(`mail.${blocked}`)
    : contact && addresses.length === 0
      ? t('mail.noAddress')
      : submitted && !recipient
        ? t('mail.noContact')
        : // An address can be saved on a contact and still not be one that mail can be sent to.
          submitted && to && !emailSendSchema.shape.to.safeParse(to).success
          ? t('mail.badAddress')
          : send.isError
            ? t(`mail.${refusal(send.error.message)}`)
            : undefined

  function submit() {
    setSubmitted(true)
    if (!contact || blocked) return
    const parsed = emailSendSchema.safeParse({ ...draft, to, contactId: contact.id })
    if (!parsed.success) return
    const { name } = contact
    // A letter that differs in any way, above all in whom it is for, is a new one: under the old key the server
    // would answer with the old one, and nothing would reach the new recipient.
    const { clientKey: key, ...letter } = parsed.data
    const tried = JSON.stringify(letter)
    const clientKey = draft.tried && draft.tried !== tried ? crypto.randomUUID() : key
    change({ clientKey, tried })
    send.mutate(
      { ...letter, clientKey },
      {
        onSuccess() {
          clear()
          toast.success(t('mail.sent', { name }))
          for (const router of [trpc.conversations, trpc.timeline])
            void queryClient.invalidateQueries(router.pathFilter())
        },
        // A refusal means that what the form knows is out of date.
        onError() {
          for (const router of [trpc.google, trpc.integrations, trpc.contacts])
            void queryClient.invalidateQueries(router.pathFilter())
        },
      },
    )
  }

  return (
    <FormDialog
      open={open}
      onOpenChange={onOpenChange}
      title={t('mail.title')}
      submit={t('mail.send')}
      cancel={t('mail.cancel')}
      close={t('mail.close')}
      // Send waits for the chosen contact: until it arrives there is no address to send to.
      busy={send.isPending || !!blocked || (!!recipient && !contact)}
      error={problem}
      onCancel={clear}
      onSubmit={submit}
    >
      {!recipient ? (
        <ContactPicker label={t('mail.contact')} exclude={[]} onPick={(chosen) => pick(chosen.id)} />
      ) : (
        <div className="text-sm">
          {addresses.length > 1 ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor={id} className="font-medium">
                {t('mail.to')}
              </label>
              <select
                id={id}
                value={to}
                className="min-h-10 rounded-lg border border-control bg-surface px-2"
                onChange={(event) => change({ to: event.target.value })}
              >
                {addresses.map((address) => (
                  <option key={address}>{address}</option>
                ))}
              </select>
              <p className="text-muted">{contact?.name}</p>
            </div>
          ) : (
            <p className="break-words">
              <span className="font-medium">{t('mail.to')}: </span>
              {[contact?.name, to].filter(Boolean).join(' · ')}
            </p>
          )}
          {!contactId && (
            <Button variant="link" size="sm" className="px-0" onClick={() => pick(undefined)}>
              {t('mail.change')}
            </Button>
          )}
        </div>
      )}
      <div ref={subject}>
        <Field
          label={t('mail.subject')}
          value={draft.subject}
          error={subjectError}
          required
          maxLength={maxEmailSubjectLength}
          autoComplete="off"
          onChange={(event) => change({ subject: event.target.value })}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${id}-text`} className="text-sm font-medium">
          {t('mail.text')}
        </label>
        <textarea
          id={`${id}-text`}
          rows={8}
          required
          maxLength={maxEmailLength}
          value={draft.text}
          aria-invalid={textError ? true : undefined}
          aria-describedby={textError ? `${id}-text-error ${id}-hint` : `${id}-hint`}
          className="field-sizing-content max-h-[40dvh] min-h-40 rounded-lg border border-control bg-surface p-3 text-sm aria-invalid:border-danger"
          onChange={(event) => change({ text: event.target.value })}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return
            event.preventDefault()
            event.currentTarget.form?.requestSubmit()
          }}
        />
        {textError && (
          <p id={`${id}-text-error`} className="text-xs text-danger">
            {textError}
          </p>
        )}
        <p id={`${id}-hint`} className="text-xs text-muted">
          {t(mailbox.simulated ? 'mail.simulated' : 'mail.hint')}
        </p>
      </div>
    </FormDialog>
  )
}
