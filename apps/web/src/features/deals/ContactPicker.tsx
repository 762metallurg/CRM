import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { trpc } from '../../lib/trpc.ts'

interface Props {
  label: string
  hint?: string
  /** Already chosen: not offered again. */
  exclude: string[]
  onPick: (contact: { id: string; name: string }) => void
}

/** Type a name, choose a contact from the matches under the field. Enter takes the first. */
export function ContactPicker({ label, hint, exclude, onPick }: Props) {
  const { t } = useTranslation()
  const id = useId()
  const [text, setText] = useState('')
  const q = text.trim()
  const found = useQuery(
    trpc.contacts.list.queryOptions({ q, limit: 8 }, { enabled: q.length > 0, placeholderData: keepPreviousData }),
  )
  const matches = q ? (found.data?.items.filter((c) => !exclude.includes(c.id)).slice(0, 5) ?? []) : []

  const pick = (contact: { id: string; name: string }) => {
    setText('')
    onPick({ id: contact.id, name: contact.name })
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      <input
        id={id}
        value={text}
        maxLength={200}
        autoComplete="off"
        aria-describedby={hint ? `${id}-hint` : undefined}
        className="min-h-10 w-full min-w-0 rounded-lg border border-control bg-surface px-3 text-sm"
        onChange={(event) => setText(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== 'Enter' || event.nativeEvent.isComposing || !q) return
          // Do not send the form around it.
          event.preventDefault()
          // Until the answer for this text arrives, the list still shows the previous one.
          if (!found.isPlaceholderData && matches[0]) pick(matches[0])
        }}
      />
      {hint && (
        <p id={`${id}-hint`} className="text-xs text-muted">
          {hint}
        </p>
      )}
      {matches.length > 0 && (
        <ul aria-busy={found.isPlaceholderData} className="rounded-lg border border-line p-1">
          {matches.map((contact) => (
            <li key={contact.id}>
              <button
                type="button"
                aria-label={t('deals.contactPicker.choose', { name: contact.name })}
                className="flex min-h-8 w-full flex-wrap items-center gap-x-2 rounded-md px-2 text-left text-sm hover:bg-accent-soft"
                onClick={() => pick(contact)}
              >
                {contact.name}
                <span className="text-xs text-muted">{contact.companyName}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <p role="status" className="text-xs text-muted empty:hidden">
        {q && found.data && !found.isPlaceholderData && matches.length === 0 ? t('deals.contactPicker.none') : ''}
      </p>
    </div>
  )
}
