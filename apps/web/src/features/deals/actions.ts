import type { DealStatus } from '@nytka/shared/constants'
import { useMutation } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { undoToast } from '../../components/undo-toast.ts'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { queryClient, trpc } from '../../lib/trpc.ts'
import { placeCard } from './board.ts'
import type { Board, Card, Deal, Stage } from './data.ts'

/** The mutation queue of changes to deals. */
export const dealChanges = 'deal-changes'

interface State {
  stageId: string
  stageName: string
  status: DealStatus
  lostReason?: string
}

/** Shows the change on the board and in the panel at once; returns how to take it back. */
async function apply(card: Card, to: State) {
  const boards = trpc.deals.board.pathFilter()
  const key = trpc.deals.get.queryKey({ id: card.id })
  await Promise.all([queryClient.cancelQueries(boards), queryClient.cancelQueries({ queryKey: key })])
  const previous = [...queryClient.getQueriesData<Board>(boards), [key, queryClient.getQueryData(key)] as const]
  queryClient.setQueriesData<Board>(
    boards,
    (board) => board && placeCard(board, card, to.status === 'open' ? to.stageId : null),
  )
  queryClient.setQueryData<Deal>(
    key,
    (deal) => deal && { ...deal, ...to, lostReason: to.status === 'lost' ? (to.lostReason ?? null) : null },
  )
  return () => {
    for (const [queryKey, data] of previous) queryClient.setQueryData(queryKey, data)
  }
}

/** Moving and closing deals: applied at once, with Undo. */
export function useDealActions(toasterId?: string) {
  const { t } = useTranslation()
  // One queue, so that an Undo can never overtake the change it takes back.
  const scope = { id: dealChanges }
  const move = useMutation({ ...trpc.deals.move.mutationOptions(), scope })
  const status = useMutation({ ...trpc.deals.setStatus.mutationOptions(), scope })

  async function run(card: Card, to: State, send: () => Promise<unknown>) {
    const rollback = await apply(card, to)
    try {
      await send()
    } catch {
      rollback()
      toast.error(t('deals.saveFailed'), { toasterId })
    }
    if (queryClient.isMutating() === 0) await invalidateRecords()
  }

  const stageChange = (card: Card, stage: Stage) =>
    run(card, { stageId: stage.id, stageName: stage.name, status: card.status }, () =>
      move.mutateAsync({ id: card.id, stageId: stage.id }),
    )

  const statusChange = (card: Card, next: DealStatus, lostReason?: string, restore?: boolean) =>
    run(card, { stageId: card.stageId, stageName: card.stageName, status: next, lostReason }, () =>
      status.mutateAsync({ id: card.id, status: next, lostReason, restore }),
    )

  const offerUndo = (message: string, undo: () => Promise<unknown>) =>
    undoToast(message, { undo: t('deals.undo'), failed: t('deals.saveFailed'), run: undo, toasterId })

  return {
    move(card: Card, stage: Stage) {
      if (stage.id === card.stageId) return
      void stageChange(card, stage)
      offerUndo(t('deals.moved', { title: card.title, stage: stage.name }), () =>
        stageChange({ ...card, stageId: stage.id, stageName: stage.name }, { id: card.stageId, name: card.stageName }),
      )
    },
    /** `reasonBefore` is what an Undo of reopening a lost deal writes back. */
    setStatus(card: Card, next: DealStatus, lostReason?: string, reasonBefore?: string) {
      void statusChange(card, next, lostReason)
      const message = { won: 'deals.markedWon', lost: 'deals.markedLost', open: 'deals.reopened' } as const
      offerUndo(t(message[next], { title: card.title }), () =>
        statusChange({ ...card, status: next }, card.status, reasonBefore, true),
      )
    },
  }
}
