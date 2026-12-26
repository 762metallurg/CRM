import { type MutationFunction, useMutation } from '@tanstack/react-query'
import { TRPCClientError } from '@trpc/client'
import type { inferInput, inferOutput } from '@trpc/tanstack-react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { optimistic } from '../../lib/optimistic.ts'
import { trpc } from '../../lib/trpc.ts'
import type { en } from './locales.en.ts'

export type Pipeline = inferOutput<typeof trpc.pipelines.list>[number]
export type Stage = Pipeline['stages'][number]

/** A stage the server has not confirmed yet has no id to act on. */
export const isPending = (stage: Stage) => stage.id.startsWith('pending-')

export function useErrorText() {
  const { t } = useTranslation()
  return (error: unknown) => {
    const code = error instanceof TRPCClientError ? error.message : ''
    const known = (
      [
        'TOO_MANY_PIPELINES',
        'TOO_MANY_STAGES',
        'LAST_PIPELINE',
        'PIPELINE_HAS_DEALS',
        'LAST_STAGE',
        'STAGE_HAS_DEALS',
        'UNKNOWN_STAGE',
        'STAGES_CHANGED',
      ] satisfies (keyof typeof en.errors)[]
    ).find((key) => key === code)
    return t(`pipeline.errors.${known ?? 'generic'}`)
  }
}

/** What a workspace starts with, named in the user's language. */
export function useDefaultPipeline() {
  const { t } = useTranslation()
  return () => ({
    name: t('pipeline.defaults.main'),
    stages: (
      [
        ['new', 10],
        ['qualified', 30],
        ['proposal', 50],
        ['negotiation', 70],
      ] as const
    ).map(([key, probability]) => ({ name: t(`pipeline.defaults.${key}`), probability })),
  })
}

/** A change shown at once, sent after the ones before it, and taken back with a message if refused. */
function useChange<Input, Output>(
  mutationFn: MutationFunction<Output, Input> | undefined,
  apply: (pipelines: Pipeline[], input: Input) => Pipeline[],
) {
  const errorText = useErrorText()
  const change = optimistic<Pipeline[], Input>(trpc.pipelines.list.queryKey(), apply)
  return useMutation({
    mutationFn,
    ...change,
    // One at a time: two quick reorders must reach the server in the order they were made.
    scope: { id: 'pipelines' },
    onError(error, input: Input, context) {
      change.onError(error, input, context)
      toast.error(errorText(error))
    },
  })
}

const eachStage = (pipelines: Pipeline[], change: (stages: Stage[]) => Stage[]) =>
  pipelines.map((p) => ({ ...p, stages: change(p.stages) }))

const inPipeline = (pipelines: Pipeline[], id: string, change: (p: Pipeline) => Pipeline) =>
  pipelines.map((p) => (p.id === id ? change(p) : p))

type Input<K extends 'rename' | 'delete' | 'addStage' | 'updateStage' | 'reorderStages' | 'deleteStage'> = inferInput<
  (typeof trpc.pipelines)[K]
>

export function usePipelineChanges() {
  const { pipelines } = trpc
  return {
    rename: useChange(pipelines.rename.mutationOptions().mutationFn, (data, input: Input<'rename'>) =>
      inPipeline(data, input.id, (p) => ({ ...p, name: input.name })),
    ),
    remove: useChange(pipelines.delete.mutationOptions().mutationFn, (data, input: Input<'delete'>) =>
      data.filter((p) => p.id !== input.id),
    ),
    addStage: useChange(pipelines.addStage.mutationOptions().mutationFn, (data, input: Input<'addStage'>) =>
      inPipeline(data, input.pipelineId, (p) => ({
        ...p,
        stages: [...p.stages, { ...input, id: `pending-${crypto.randomUUID()}`, dealCount: 0 }],
      })),
    ),
    updateStage: useChange(pipelines.updateStage.mutationOptions().mutationFn, (data, input: Input<'updateStage'>) =>
      eachStage(data, (stages) =>
        stages.map((s) =>
          s.id === input.id ? { ...s, name: input.name ?? s.name, probability: input.probability ?? s.probability } : s,
        ),
      ),
    ),
    reorder: useChange(pipelines.reorderStages.mutationOptions().mutationFn, (data, input: Input<'reorderStages'>) =>
      inPipeline(data, input.pipelineId, (p) => ({
        ...p,
        stages: input.stageIds.flatMap((id) => p.stages.filter((s) => s.id === id)),
      })),
    ),
    deleteStage: useChange(pipelines.deleteStage.mutationOptions().mutationFn, (data, input: Input<'deleteStage'>) =>
      eachStage(data, (stages) => {
        const gone = stages.find((s) => s.id === input.id)
        if (!gone) return stages
        return stages
          .filter((s) => s !== gone)
          .map((s) => (s.id === input.moveToStageId ? { ...s, dealCount: s.dealCount + gone.dealCount } : s))
      }),
    ),
  }
}

export type PipelineChanges = ReturnType<typeof usePipelineChanges>
