import type { Currency, Locale } from '@nytka/shared/constants'
import { useMutation, useQuery } from '@tanstack/react-query'
import type { inferOutput } from '@trpc/tanstack-react-query'
import { useEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { formatMoney } from '../../lib/money.ts'
import { queryClient, trpc } from '../../lib/trpc.ts'

export type Pipeline = inferOutput<typeof trpc.pipelines.list>[number]
export type Board = inferOutput<typeof trpc.deals.board>
export type Card = Board['stages'][number]['items'][number]
export type Deal = inferOutput<typeof trpc.deals.get>
export type Stage = { id: string; name: string }

/** The pipelines of the workspace. The first one is created here, with names in the user's language. */
export function usePipelines(create = true) {
  const { t } = useTranslation()
  const query = useQuery(trpc.pipelines.list.queryOptions())
  const ensure = useMutation(
    trpc.pipelines.ensure.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries(trpc.pipelines.pathFilter()),
    }),
  )
  const asked = useRef(false)
  const none = create && query.data?.length === 0
  const { mutate } = ensure

  useEffect(() => {
    if (!none || asked.current) return
    asked.current = true
    mutate({
      name: t('deals.defaults.pipeline'),
      stages: [
        { name: t('deals.defaults.new'), probability: 10 },
        { name: t('deals.defaults.qualified'), probability: 30 },
        { name: t('deals.defaults.proposal'), probability: 50 },
        { name: t('deals.defaults.negotiation'), probability: 70 },
      ],
    })
  }, [none, mutate, t])

  return {
    pipelines: query.data?.length ? query.data : undefined,
    failed: (query.isError && !query.data) || ensure.isError,
    retry() {
      asked.current = false
      ensure.reset()
      void query.refetch()
    },
  }
}

/** Amounts of different currencies are listed side by side, never added up. */
export const formatTotals = (totals: { currency: Currency; amount: number }[], locale: Locale) =>
  totals.map((total) => formatMoney(total.amount, total.currency, locale)).join(' · ')

export function sumByCurrency(deals: { currency: Currency; amount: number }[]) {
  const sums = new Map<Currency, number>()
  for (const deal of deals) sums.set(deal.currency, (sums.get(deal.currency) ?? 0) + deal.amount)
  return [...sums].map(([currency, amount]) => ({ currency, amount }))
}
