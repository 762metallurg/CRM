import { useMutation, useQuery } from '@tanstack/react-query'
import type { inferOutput } from '@trpc/tanstack-react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { optimistic } from '../../lib/optimistic.ts'
import { queryClient, trpc } from '../../lib/trpc.ts'

export type Rule = inferOutput<typeof trpc.automation.list>[number]
export type Run = inferOutput<typeof trpc.automation.runs>[number]

export const invalidateRules = () => queryClient.invalidateQueries(trpc.automation.pathFilter())

export function useSwitchRule() {
  const { t } = useTranslation()
  const change = optimistic<Rule[], { id: string; enabled: boolean }>(trpc.automation.list.queryKey(), (rules, input) =>
    rules.map((r) => (r.id === input.id ? { ...r, enabled: input.enabled } : r)),
  )
  return useMutation({
    mutationFn: trpc.automation.setEnabled.mutationOptions().mutationFn,
    ...change,
    scope: { id: 'automation' },
    onError(error, input, context) {
      change.onError(error, input, context)
      toast.error(t('automation.switchFailed'))
    },
  })
}

/** Rules run on the server in their own time, so the log is asked for again while it is on screen. */
export const useRuns = () => useQuery(trpc.automation.runs.queryOptions({}, { refetchInterval: 10_000 }))

/** Every stage of every pipeline, named with its pipeline when there are several. */
export function useStages() {
  const { data } = useQuery(trpc.pipelines.list.queryOptions())
  const pipelines = data ?? []
  const stages = pipelines.flatMap((p) =>
    p.stages.map((s) => ({ id: s.id, name: pipelines.length > 1 ? `${p.name} · ${s.name}` : s.name })),
  )
  return { stages, loaded: !!data }
}
