import { cn } from '../../lib/cn.ts'
import { initials } from '../tasks/format.ts'

/** Decorative: the name is always written next to it. */
export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      aria-hidden
      className={cn(
        'flex size-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-xs font-semibold text-accent',
        className,
      )}
    >
      {initials(name)}
    </span>
  )
}
