import { type FocusEvent, type ReactNode, useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { cn } from '../../lib/cn.ts'
import { useMounted } from '../../lib/mounted.ts'
import { lostDuration } from './data.ts'

export const inputClass = 'min-h-9 w-full min-w-0 rounded-lg border border-control bg-surface px-2 text-sm'

interface Props {
  label: string
  value: string
  /** Shown instead of an empty value. */
  emptyText?: string
  onSave: (value: string) => Promise<unknown>
  required?: boolean
  disabled?: boolean
  type?: 'text' | 'email' | 'tel'
  list?: string
  className?: string
  onDraft?: (draft: string) => void
  /** Extra content under the input while editing, such as a warning. */
  children?: (draft: string) => ReactNode
}

/** A value that turns into an input on click. Enter or leaving saves, Esc cancels. */
export function InlineText({
  label,
  value,
  emptyText,
  onSave,
  required,
  disabled,
  type = 'text',
  list,
  className,
  onDraft,
  children,
}: Props) {
  const { t } = useTranslation()
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState<'required' | 'failed'>()
  const input = useRef<HTMLInputElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const focusNext = useRef<'input' | 'button' | null>(null)
  const mounted = useMounted()

  useEffect(() => {
    if (focusNext.current === 'input') input.current?.select()
    else if (focusNext.current === 'button') button.current?.focus()
    else return
    focusNext.current = null
  })

  const close = () => {
    setDraft(null)
    setError(undefined)
  }

  async function commit(byKeyboard: boolean) {
    if (draft === null) return
    const next = draft.trim()
    if (required && !next) {
      // Leaving an emptied required field keeps the old value; Enter explains why nothing happened.
      return byKeyboard ? setError('required') : close()
    }
    if (byKeyboard) focusNext.current = 'button'
    close()
    if (next === value) return
    try {
      await onSave(next)
    } catch {
      // The panel closed or moved to another record: say so app-wide, with the text so it is not lost.
      if (!mounted.current) {
        toast.error(t('record.saveLost', { field: label }), { description: next || undefined, duration: lostDuration })
        return
      }
      // Bring the typed text back. Focus stays wherever the user has moved to.
      setDraft((current) => current ?? draft)
      setError('failed')
    }
  }

  if (draft === null)
    return (
      <button
        ref={button}
        type="button"
        disabled={disabled}
        className={cn(
          '-mx-2 flex min-h-8 max-w-full items-center rounded-lg px-2 text-left text-sm break-all hover:bg-accent-soft',
          !value && 'text-muted',
          className,
        )}
        onClick={() => {
          focusNext.current = 'input'
          setDraft(value)
        }}
      >
        <span className="sr-only">{t('record.editLabel', { field: label })} </span>
        {value || emptyText || t('record.empty')}
      </button>
    )

  const leave = (event: FocusEvent) => {
    if (!event.currentTarget.contains(event.relatedTarget)) void commit(false)
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only watches focus leaving the editor.
    <div data-editing onBlur={leave} className="flex flex-col gap-1">
      <input
        ref={input}
        id={id}
        type={type}
        list={list}
        value={draft}
        maxLength={200}
        autoComplete="off"
        aria-label={label}
        aria-invalid={error !== undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        className={inputClass}
        onChange={(event) => {
          setDraft(event.target.value)
          onDraft?.(event.target.value)
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            void commit(true)
          } else if (event.key === 'Escape') {
            focusNext.current = 'button'
            close()
          }
        }}
      />
      {error && (
        <p id={`${id}-error`} role="alert" className="text-xs text-danger">
          {t(error === 'required' ? 'record.required' : 'record.saveFailed')}
        </p>
      )}
      {children?.(draft)}
    </div>
  )
}
