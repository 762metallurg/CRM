import type { Board, Card } from './data.ts'

/** The board with a card taken off every column and put on top of `stageId`; null leaves it off the board. */
export function placeCard(board: Board, card: Card, stageId: string | null): Board {
  return {
    stages: board.stages.map((stage) => {
      const had = stage.items.find((item) => item.id === card.id)
      const gets = stage.id === stageId
      if (!had && !gets) return stage
      let { count, totals } = stage
      const add = (amount: number, currency: Card['currency'], step: 1 | -1) => {
        count += step
        const current = totals.find((t) => t.currency === currency)?.amount ?? 0
        totals = [...totals.filter((t) => t.currency !== currency), { currency, amount: current + step * amount }]
          .filter((t) => t.currency !== currency || t.amount > 0)
          .sort((a, b) => a.currency.localeCompare(b.currency))
      }
      let items = stage.items.filter((item) => item.id !== card.id)
      if (had) add(had.amount, had.currency, -1)
      if (gets) {
        add(card.amount, card.currency, 1)
        items = [{ ...card, stageId: stage.id, stageName: stage.name, status: 'open' }, ...items]
      }
      return { ...stage, count, totals, items }
    }),
  }
}
