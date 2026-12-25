import type { Locale } from '@nytka/shared/constants'
import { Plus } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { ChoiceChip } from '../../components/FilterChip.tsx'
import { Button } from '../../components/ui/button.tsx'
import { DealCard } from './DealCard.tsx'
import { type Board, type Card, formatTotals } from './data.ts'
import type { MoveChoice } from './MoveMenu.tsx'

interface Props {
  stages: Board['stages']
  selected: string | undefined
  onSelect: (stageId: string) => void
  onChoose: (card: Card, choice: MoveChoice) => void
  onAdd: (stageId: string) => void
  onShowAll: () => void
}

/** The board on a small screen: one stage at a time. */
export function PhoneStages({ stages, selected, onSelect, onChoose, onAdd, onShowAll }: Props) {
  const { t, i18n } = useTranslation()
  const locale = i18n.language as Locale
  const stage = stages.find((s) => s.id === selected) ?? stages[0]
  if (!stage) return null
  return (
    <div className="mt-4 flex flex-col gap-3">
      <fieldset className="flex flex-wrap gap-2">
        <legend className="sr-only">{t('deals.stages')}</legend>
        {stages.map((s) => (
          <ChoiceChip key={s.id} selected={s.id === stage.id} onClick={() => onSelect(s.id)}>
            {s.name} {s.count.toLocaleString(locale)}
          </ChoiceChip>
        ))}
      </fieldset>
      {stage.totals.length > 0 && (
        <p className="text-sm text-muted">{t('deals.total', { total: formatTotals(stage.totals, locale) })}</p>
      )}
      {stage.count === 0 && <p className="text-sm text-muted">{t('deals.emptyStage')}</p>}
      <ul className="flex flex-col gap-3">
        {stage.items.map((card) => (
          <DealCard key={card.id} card={card} stages={stages} onChoose={onChoose} wide />
        ))}
      </ul>
      {stage.count > stage.items.length && (
        <Button variant="link" size="sm" onClick={onShowAll}>
          {t('deals.moreInTable', { shown: stage.items.length, count: stage.count })}
        </Button>
      )}
      <Button variant="ghost" onClick={() => onAdd(stage.id)}>
        <Plus size={16} aria-hidden />
        {t('deals.addShort')}
      </Button>
    </div>
  )
}
