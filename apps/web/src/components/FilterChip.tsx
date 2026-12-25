import { X } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'
import { cn } from '../lib/cn.ts'

const chip =
  'inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 text-sm motion-safe:transition-colors hover:bg-accent-soft'
const off = 'border-line bg-surface'
/** Weight and border as well as colour, so that colour is not the only signal. */
const on = 'border-accent bg-accent-soft font-medium'

/** A quick filter from a short set: pick one. */
export function ChoiceChip({ selected, className, ...props }: ComponentProps<'button'> & { selected: boolean }) {
  return (
    <button type="button" aria-pressed={selected} className={cn(chip, selected ? on : off, className)} {...props} />
  )
}

/** An active filter on a list. Pressing it removes the filter. */
export function RemovableChip({
  children,
  removeLabel,
  onRemove,
}: {
  children: ReactNode
  removeLabel: string
  onRemove: () => void
}) {
  return (
    <span className={cn(chip, off, 'pr-1 hover:bg-surface')}>
      {children}
      <button
        type="button"
        aria-label={removeLabel}
        className="flex size-8 items-center justify-center rounded-md text-muted hover:bg-accent-soft hover:text-ink"
        onClick={onRemove}
      >
        <X size={14} aria-hidden />
      </button>
    </span>
  )
}
