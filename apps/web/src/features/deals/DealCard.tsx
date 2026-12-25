import type { Locale } from '@nytka/shared/constants'
import { MoreHorizontal } from 'lucide-react'
import { type ComponentProps, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { formatMoney } from '../../lib/money.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { letterOf, singleKeysEnabled } from '../../lib/shortcuts.ts'
import type { Card, Stage } from './data.ts'
import { type MoveChoice, MoveMenu } from './MoveMenu.tsx'
import { NextStep } from './NextStep.tsx'

export interface CardActions {
  stages: Stage[]
  onChoose: (card: Card, choice: MoveChoice) => void
}

export const cardClass = (card: Card) =>
  cn('rounded-xl border bg-surface p-3', card.nextStep ? 'border-line' : 'border-warning')

export function CardBody({ card, title }: { card: Card; title?: React.ReactNode }) {
  const { i18n } = useTranslation()
  return (
    <>
      {title ?? <p className="text-sm font-semibold break-words">{card.title}</p>}
      <div className="mt-1 flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
        <span className="min-w-0 truncate text-muted">{card.companyName}</span>
        <span className="ml-auto font-semibold tabular-nums">
          {formatMoney(card.amount, card.currency, i18n.language as Locale)}
        </span>
      </div>
      <NextStep deal={card} className="mt-1.5" />
    </>
  )
}

interface Props extends CardActions, Omit<ComponentProps<'li'>, 'onClick'> {
  card: Card
  /** A full-width "Move to…" under the card, as on a phone; otherwise a small button on it. */
  wide?: boolean
}

export function DealCard({ card, stages, onChoose, wide, className, onKeyDown, ...props }: Props) {
  const { t } = useTranslation()
  const openRecord = useOpenRecord()
  const [menu, setMenu] = useState(false)
  const open = () => void openRecord({ dealId: card.id })
  const moveName = t('deals.moveCard', { title: card.title })
  const trigger = wide ? (
    <Button variant="outline" className="w-full">
      {t('deals.moveTo')}
      <span className="sr-only">{card.title}</span>
    </Button>
  ) : (
    <Button
      variant="ghost"
      size="icon"
      className="absolute top-1 right-1 size-8"
      aria-label={moveName}
      title={moveName}
    >
      <MoreHorizontal size={16} aria-hidden />
    </Button>
  )
  const menuElement = (
    <MoveMenu
      stages={stages}
      currentStageId={card.stageId}
      open={menu}
      onOpenChange={setMenu}
      onChoose={(choice) => onChoose(card, choice)}
    >
      {trigger}
    </MoveMenu>
  )

  return (
    // The keyboard path for a click on the card is the title button inside it.
    <li
      data-card={card.id}
      className={cn('list-none', wide && 'flex flex-col gap-2', className)}
      {...props}
      onKeyDown={(event) => {
        // Events from the open menu bubble here through React, though it is elsewhere on the page.
        if (event.currentTarget.contains(event.target as Node)) onKeyDown?.(event)
        const onTitle = (event.target as Element).hasAttribute('data-row-open')
        if (
          letterOf(event) !== 'm' ||
          !singleKeysEnabled() ||
          !onTitle ||
          event.ctrlKey ||
          event.metaKey ||
          event.altKey
        )
          return
        event.preventDefault()
        setMenu(true)
      }}
    >
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: the title button is the keyboard path. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a larger target for the title button. */}
      <div
        className={cn(cardClass(card), 'relative cursor-pointer hover:border-accent')}
        onClick={(event) => {
          const target = event.target as Element
          if (!event.currentTarget.contains(target) || target.closest('button')) return
          open()
        }}
      >
        <CardBody
          card={card}
          title={
            <button
              type="button"
              data-row-open
              aria-describedby={wide ? undefined : 'card-hint'}
              className={cn('block min-h-6 w-full text-left text-sm font-semibold break-words', !wide && 'pr-7')}
              onClick={open}
            >
              {card.title}
            </button>
          }
        />
        {!wide && menuElement}
      </div>
      {wide && menuElement}
    </li>
  )
}
