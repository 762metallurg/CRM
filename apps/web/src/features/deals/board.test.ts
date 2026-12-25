import { expect, it } from 'vitest'
import { placeCard } from './board.ts'
import type { Board, Card } from './data.ts'

const card = { id: 'a', amount: 500, currency: 'UAH', stageId: 'new', stageName: 'New' } as Card
const board = {
  stages: [
    {
      id: 'new',
      name: 'New',
      count: 2,
      totals: [
        { currency: 'UAH', amount: 500 },
        { currency: 'USD', amount: 100 },
      ],
      items: [card, { id: 'b', amount: 100, currency: 'USD' } as Card],
    },
    { id: 'won', name: 'Next', count: 0, totals: [], items: [] },
  ],
} as unknown as Board

it('moves a card with its count and totals, keeping currencies apart', () => {
  const [from, to] = placeCard(board, card, 'won').stages
  expect(from).toMatchObject({ count: 1, totals: [{ currency: 'USD', amount: 100 }] })
  expect(to).toMatchObject({ count: 1, totals: [{ currency: 'UAH', amount: 500 }] })
  expect(to?.items[0]).toMatchObject({ id: 'a', stageId: 'won', stageName: 'Next' })
})

it('takes a closed deal off the board and puts a reopened one back', () => {
  const closed = placeCard(board, card, null)
  expect(closed.stages.flatMap((s) => s.items.map((i) => i.id))).toEqual(['b'])
  expect(placeCard(closed, card, 'new').stages[0]).toMatchObject({ count: 2, totals: board.stages[0]?.totals })
})
