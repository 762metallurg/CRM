import { MoreHorizontal } from 'lucide-react'
import { DropdownMenu } from 'radix-ui'
import { useRef } from 'react'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'

interface Action {
  label: string
  run: () => void
  disabled?: boolean
  danger?: boolean
}

/** The "⋯" menu of a row. */
export function ActionMenu({ label, actions, disabled }: { label: string; actions: Action[]; disabled?: boolean }) {
  const trigger = useRef<HTMLButtonElement>(null)
  const chosen = useRef<Action['run']>(null)
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger asChild>
        <Button ref={trigger} variant="ghost" size="icon" className="shrink-0" aria-label={label} disabled={disabled}>
          <MoreHorizontal size={18} aria-hidden />
        </Button>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align="end"
          sideOffset={4}
          className="z-30 min-w-44 rounded-lg border border-line bg-surface p-1 text-ink shadow-lg"
          onCloseAutoFocus={(event) => {
            const run = chosen.current
            if (!run) return
            // Run once the menu is gone, so that what opens keeps the focus and returns it to this button.
            chosen.current = null
            event.preventDefault()
            trigger.current?.focus()
            run()
          }}
        >
          {actions.map((action) => (
            <DropdownMenu.Item
              key={action.label}
              disabled={action.disabled}
              onSelect={() => {
                chosen.current = action.run
              }}
              className={cn(
                'flex min-h-8 cursor-pointer items-center rounded-md px-3 text-sm outline-none data-disabled:cursor-default data-disabled:opacity-50 data-highlighted:bg-accent-soft',
                action.danger && 'text-danger',
              )}
            >
              {action.label}
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
