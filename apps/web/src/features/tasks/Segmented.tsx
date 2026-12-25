import { cn } from '../../lib/cn.ts'

/** A choice of two or three, where one is always on. */
export function Segmented<Value extends string>({
  label,
  value,
  options,
  onChange,
  className,
}: {
  label: string
  value: Value
  options: { value: Value; label: string }[]
  onChange: (value: Value) => void
  className?: string
}) {
  return (
    <fieldset className={cn('flex w-fit gap-1 rounded-lg border border-line bg-surface p-1', className)}>
      <legend className="sr-only">{label}</legend>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          className={cn(
            'min-h-8 rounded-md px-3 text-sm hover:bg-accent-soft motion-safe:transition-colors',
            option.value === value ? 'bg-accent-soft font-semibold text-ink' : 'text-muted',
          )}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </fieldset>
  )
}
