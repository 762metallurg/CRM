import { type ComponentProps, useId, useState } from 'react'
import { cn } from '../../lib/cn.ts'

export const inputClass =
  'min-h-10 w-full min-w-0 rounded-lg border border-control bg-surface px-3 text-sm aria-invalid:border-danger disabled:opacity-60'

type Props = Omit<ComponentProps<'input'>, 'value' | 'onChange'> & {
  value: string
  /** The text in its saved form, or null if it cannot be saved. */
  parse: (draft: string) => string | null
  invalid: string
  /** Rejects when the server refuses; the typed text then comes back. */
  onSave: (value: string) => Promise<unknown>
}

/** An input that is always there. Enter or leaving saves, Esc cancels. */
export function EditField({ value, parse, invalid, onSave, className, ...props }: Props) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const [rejected, setRejected] = useState(false)

  const reset = () => {
    setDraft(null)
    setRejected(false)
  }

  async function commit(byKeyboard: boolean) {
    if (draft === null) return
    const next = parse(draft)
    // Leaving a value that cannot be saved keeps the old one; Enter explains why nothing happened.
    if (next === null) return byKeyboard ? setRejected(true) : reset()
    reset()
    if (next === value) return
    try {
      await onSave(next)
    } catch {
      // The message is shown by whoever saves.
      setDraft((current) => current ?? draft)
    }
  }

  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      <input
        autoComplete="off"
        {...props}
        value={draft ?? value}
        aria-invalid={rejected || undefined}
        aria-describedby={rejected ? id : undefined}
        className={inputClass}
        onChange={(event) => {
          setDraft(event.target.value)
          setRejected(false)
        }}
        onBlur={() => void commit(false)}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing) return
          if (event.key === 'Enter') {
            event.preventDefault()
            void commit(true)
          } else if (event.key === 'Escape' && draft !== null) {
            event.preventDefault()
            reset()
          }
        }}
      />
      {rejected && (
        <p id={id} role="alert" className="text-xs text-danger">
          {invalid}
        </p>
      )}
    </div>
  )
}

export const parseName = (draft: string) => draft.trim() || null

export function parseProbability(draft: string) {
  const digits = draft.replace('%', '').trim()
  return /^\d{1,3}$/.test(digits) && Number(digits) <= 100 ? String(Number(digits)) : null
}
