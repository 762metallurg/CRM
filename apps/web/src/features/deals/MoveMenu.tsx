import { DropdownMenu } from 'radix-ui'
import { type ComponentProps, type KeyboardEvent, type ReactNode, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import type { Stage } from './data.ts'

export type MoveChoice = { stage: Stage } | { status: 'won' | 'lost' }

const item =
  'flex min-h-9 cursor-pointer items-center justify-between gap-6 rounded-md px-3 text-sm outline-none data-highlighted:bg-accent-soft'

interface Props {
  stages: Stage[]
  currentStageId: string
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Called once the menu has closed and focus is back on its button. */
  onChoose: (choice: MoveChoice) => void
  children: ReactNode
  align?: ComponentProps<typeof DropdownMenu.Content>['align']
}

/** "Move to…": the other stages (keys 1–9), Won (W) and Lost (L). The click and keyboard path for a drag. */
export function MoveMenu(props: Props) {
  const { t } = useTranslation()
  const chosen = useRef<MoveChoice | null>(null)
  const trigger = useRef<HTMLButtonElement>(null)

  const choose = (choice: MoveChoice) => {
    chosen.current = choice
    props.onOpenChange(false)
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.ctrlKey || event.metaKey || event.altKey) return
    // On a Ukrainian layout these keys type Cyrillic letters, so fall back to the physical key.
    const key = /^[a-z]$/i.test(event.key) ? event.key.toLowerCase() : event.code.replace('Key', '').toLowerCase()
    const stage = props.stages[Number(event.key) - 1]
    const choice: MoveChoice | null =
      stage && stage.id !== props.currentStageId
        ? { stage }
        : key === 'w'
          ? { status: 'won' }
          : key === 'l'
            ? { status: 'lost' }
            : null
    if (!choice) return
    event.preventDefault()
    choose(choice)
  }

  return (
    <DropdownMenu.Root open={props.open} onOpenChange={props.onOpenChange}>
      <DropdownMenu.Trigger asChild ref={trigger}>
        {props.children}
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          align={props.align ?? 'end'}
          sideOffset={4}
          collisionPadding={8}
          className="z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-52 overflow-y-auto rounded-lg border border-line bg-surface p-1 text-ink shadow-lg"
          onKeyDown={onKeyDown}
          onCloseAutoFocus={(event) => {
            const choice = chosen.current
            if (!choice) return
            chosen.current = null
            event.preventDefault()
            trigger.current?.focus()
            props.onChoose(choice)
          }}
        >
          <DropdownMenu.Label className="px-3 py-1 text-xs text-muted">{t('deals.moveTo')}</DropdownMenu.Label>
          {props.stages.map(
            (stage, index) =>
              stage.id !== props.currentStageId && (
                <DropdownMenu.Item key={stage.id} className={item} onSelect={() => choose({ stage })}>
                  {stage.name}
                  {index < 9 && (
                    <span aria-hidden className="text-xs text-muted">
                      {index + 1}
                    </span>
                  )}
                </DropdownMenu.Item>
              ),
          )}
          <DropdownMenu.Separator className="my-1 h-px bg-line" />
          {(['won', 'lost'] as const).map((status) => (
            <DropdownMenu.Item key={status} className={item} onSelect={() => choose({ status })}>
              {t(`deals.${status}`)}
              <span aria-hidden className="text-xs text-muted">
                {status === 'won' ? 'W' : 'L'}
              </span>
            </DropdownMenu.Item>
          ))}
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  )
}
