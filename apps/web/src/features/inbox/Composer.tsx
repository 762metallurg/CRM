import { type IntegrationProvider, maxEmailLength, maxMessageLength } from '@nytka/shared/constants'
import { Link } from '@tanstack/react-router'
import { SendHorizontal } from 'lucide-react'
import { type FormEvent, type Ref, useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { useMediaQuery } from '../../lib/media.ts'
import { drafts, send } from './outbox.ts'

interface Props {
  ref: Ref<HTMLTextAreaElement>
  conversationId: string
  provider: IntegrationProvider
  /** A mail thread: longer, and Enter alone does not send. */
  email: boolean
}

export function Composer({ ref, conversationId, provider, email }: Props) {
  const { t } = useTranslation()
  const id = useId()
  const [text, setText] = useState(() => drafts.get(conversationId) ?? '')
  // An on-screen keyboard has no Shift+Enter: there Enter makes a new line and the button sends.
  const touch = useMediaQuery('(pointer: coarse)')

  const type = (next: string) => {
    drafts.set(conversationId, next)
    setText(next)
  }

  function submit(event?: FormEvent) {
    event?.preventDefault()
    const body = text.trim()
    if (!body) return
    send(conversationId, body)
    type('')
  }

  const limit = email ? maxEmailLength : maxMessageLength
  const full = text.length >= limit

  return (
    <form
      onSubmit={submit}
      className="m-3 mt-0 flex flex-wrap items-end gap-2 rounded-xl border border-control bg-surface p-2 has-[textarea:focus-visible]:outline-2 has-[textarea:focus-visible]:outline-accent md:m-4 md:mt-0"
    >
      <label htmlFor={id} className="sr-only">
        {t('inbox.composer.label')}
      </label>
      <textarea
        ref={ref}
        id={id}
        rows={email ? 3 : 1}
        aria-describedby={email ? `${id}-hint` : undefined}
        maxLength={limit}
        value={text}
        placeholder={t(
          email
            ? 'inbox.composer.placeholderEmail'
            : provider === 'telegram'
              ? 'inbox.composer.placeholderTelegram'
              : 'inbox.composer.placeholderSimulator',
        )}
        className="field-sizing-content max-h-40 min-h-9 min-w-0 flex-1 resize-none bg-transparent px-1 py-2 text-sm outline-none placeholder:text-muted"
        onChange={(event) => type(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
          // A letter has paragraphs, and cannot be taken back: Enter alone never sends one.
          if (email ? !(event.ctrlKey || event.metaKey) : event.shiftKey || touch) return
          submit(event)
        }}
      />
      <Button type="submit" size="sm" className="min-h-9" disabled={!text.trim()}>
        <SendHorizontal size={16} aria-hidden />
        <span className="max-sm:sr-only">{t('inbox.composer.send')}</span>
      </Button>
      {email && (
        <p id={`${id}-hint`} className="w-full px-1 text-xs text-muted pointer-coarse:sr-only">
          {t('inbox.composer.emailHint')}
        </p>
      )}
      <p role="status" className="w-full px-1 text-xs text-warning empty:hidden">
        {full ? t('inbox.composer.limit', { count: limit }) : ''}
      </p>
    </form>
  )
}

export type ReadOnlyReason = 'disconnected' | 'googleDisconnected' | 'googleReconnect' | 'googleNoSend' | 'googleOff'

/** In the composer's place when nothing can be sent. */
export function ReadOnly({ reason }: { reason: ReadOnlyReason }) {
  const { t } = useTranslation()
  return (
    <div className="m-3 mt-0 rounded-xl border border-line bg-warning-soft p-3 text-sm text-warning md:m-4 md:mt-0">
      <p>{t(`inbox.composer.${reason}`)}</p>
      <Link
        to="/settings"
        search={{ section: 'integrations' }}
        className="mt-1 inline-flex min-h-8 items-center font-medium underline underline-offset-4"
      >
        {t('inbox.composer.reconnect')}
      </Link>
    </div>
  )
}
