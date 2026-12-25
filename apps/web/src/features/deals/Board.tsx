import {
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  TouchSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import type { Locale } from '@nytka/shared/constants'
import { Plus } from 'lucide-react'
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useListKeys } from '../../components/list-keys.ts'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { CardBody, cardClass, DealCard } from './DealCard.tsx'
import { type Board as BoardData, type Card, formatTotals } from './data.ts'
import type { MoveChoice } from './MoveMenu.tsx'

type Column = BoardData['stages'][number]

interface Props {
  stages: Column[]
  onChoose: (card: Card, choice: MoveChoice) => void
  onAdd: (stageId: string) => void
  onShowAll: () => void
}

/** A card that can be dragged with a mouse or a finger. Keys and the menu do the same without dragging. */
function DraggableCard(props: Omit<Parameters<typeof DealCard>[0], 'ref'>) {
  const { listeners, setNodeRef, isDragging } = useDraggable({ id: props.card.id, data: { card: props.card } })
  return (
    <DealCard
      ref={setNodeRef}
      {...props}
      {...listeners}
      onKeyDown={props.onKeyDown}
      className={cn(isDragging && 'opacity-40')}
    />
  )
}

function DropColumn({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id })
  return (
    <section
      ref={setNodeRef}
      aria-label={label}
      className={cn('flex w-68 shrink-0 flex-col gap-2 rounded-xl p-1', isOver && 'bg-accent-soft')}
    >
      {children}
    </section>
  )
}

export default function Board({ stages, onChoose, onAdd, onShowAll }: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language as Locale
  const root = useRef<HTMLDivElement>(null)
  const [dragged, setDragged] = useState<Card | null>(null)
  // A card remounts in its new column, so focus has to be put back once it is there.
  const focusNext = useRef<string | null>(null)
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    // Holding still first leaves swiping for scrolling.
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  )

  useEffect(() => {
    const selector = focusNext.current
    if (!selector) return
    const target = root.current?.querySelector<HTMLElement>(selector)
    if (!target) return
    focusNext.current = null
    target.focus()
  })

  const titleOf = (id: string) => `[data-card="${id}"] [data-row-open]`

  function choose(card: Card, choice: MoveChoice) {
    if ('stage' in choice) focusNext.current = titleOf(card.id)
    else if (choice.status === 'won') {
      // The card leaves the board: go to its neighbour, or to the column.
      const own = stages.find((s) => s.id === card.stageId)?.items ?? []
      const at = own.findIndex((item) => item.id === card.id)
      const neighbour = own[at + 1] ?? own[at - 1]
      focusNext.current = neighbour ? titleOf(neighbour.id) : `[data-add="${card.stageId}"]`
    }
    onChoose(card, choice)
  }

  function cardKeys(card: Card, event: KeyboardEvent) {
    if (!event.shiftKey || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return
    event.preventDefault()
    const at = stages.findIndex((s) => s.id === card.stageId)
    const stage = stages[at + (event.key === 'ArrowRight' ? 1 : -1)]
    if (stage) choose(card, { stage })
  }

  const shortcuts = useListKeys((step) => {
    const cards = [...(root.current?.querySelectorAll<HTMLElement>('[data-row-open]') ?? [])]
    const current = cards.indexOf(document.activeElement as HTMLElement)
    cards[Math.max(0, Math.min(cards.length - 1, current + step))]?.focus()
  })

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={pointerWithin}
      // The toast that follows a drop announces it, in the app's language.
      accessibility={{
        announcements: {
          onDragStart: () => undefined,
          onDragOver: () => undefined,
          onDragEnd: () => undefined,
          onDragCancel: () => undefined,
        },
        screenReaderInstructions: { draggable: '' },
      }}
      onDragStart={({ active }) => setDragged(active.data.current?.card as Card)}
      onDragCancel={() => setDragged(null)}
      onDragEnd={({ active, over }) => {
        setDragged(null)
        const card = active.data.current?.card as Card
        const stage = stages.find((s) => s.id === over?.id)
        if (stage && stage.id !== card.stageId) onChoose(card, { stage })
      }}
    >
      <p id="card-hint" className="sr-only">
        {t('deals.cardHint')}
      </p>
      <div ref={root} className="mt-4 flex items-start gap-2 overflow-x-auto pb-4">
        {stages.map((stage) => (
          <DropColumn key={stage.id} id={stage.id} label={stage.name}>
            <div className="flex flex-wrap items-baseline gap-x-2 px-2">
              <h2 className="text-sm font-semibold break-words">{stage.name}</h2>
              <p className="text-xs text-muted">
                <span aria-hidden>{stage.count.toLocaleString(locale)}</span>
                <span className="sr-only">{t('deals.count', { count: stage.count })}</span>
                {stage.totals.length > 0 && ` · ${formatTotals(stage.totals, locale)}`}
              </p>
            </div>
            <ul className="flex flex-col gap-2">
              {stage.items.map((card) => (
                <DraggableCard
                  key={card.id}
                  card={card}
                  stages={stages}
                  onChoose={choose}
                  onKeyDown={(event) => cardKeys(card, event)}
                />
              ))}
            </ul>
            {stage.count > stage.items.length && (
              <Button variant="link" size="sm" onClick={onShowAll}>
                {t('deals.moreInTable', { shown: stage.items.length, count: stage.count })}
              </Button>
            )}
            <Button
              variant="ghost"
              size="sm"
              data-add={stage.id}
              className="justify-start"
              aria-label={t('deals.addToStage', { stage: stage.name })}
              onClick={() => onAdd(stage.id)}
            >
              <Plus size={14} aria-hidden />
              {t('deals.addShort')}
            </Button>
          </DropColumn>
        ))}
      </div>
      {/* Single-key shortcuts must be possible to turn off (WCAG 2.1.4). */}
      <label className="flex min-h-8 w-fit items-center gap-2 text-xs text-muted">
        <input
          type="checkbox"
          className="size-4 accent-accent"
          checked={shortcuts.enabled}
          onChange={(event) => shortcuts.setEnabled(event.target.checked)}
        />
        {t('deals.shortcuts')}
      </label>
      <DragOverlay dropAnimation={null}>
        {dragged && (
          <div className={cn(cardClass(dragged), 'cursor-grabbing shadow-xl')}>
            <CardBody card={dragged} />
          </div>
        )}
      </DragOverlay>
    </DndContext>
  )
}
