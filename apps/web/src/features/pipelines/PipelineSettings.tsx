import { useMutation, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { LoadError } from '../../components/LoadError.tsx'
import { undoToast } from '../../components/undo-toast.ts'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { useMounted } from '../../lib/mounted.ts'
import { trpc } from '../../lib/trpc.ts'
import { AddStage } from './AddStage.tsx'
import { DeleteStageDialog } from './DeleteStageDialog.tsx'
import { isPending, type Pipeline, useDefaultPipeline, usePipelineChanges } from './data.ts'
import { NewPipelineDialog } from './NewPipelineDialog.tsx'
import { PipelineBar } from './PipelineBar.tsx'
import { PipelineSkeleton } from './PipelineSkeleton.tsx'
import { StageList } from './StageList.tsx'

interface Props {
  /** The pipeline named in the URL; the first one when absent or gone. */
  selected?: string
  onSelect: (id: string | undefined) => void
}

export default function PipelineSettings({ selected, onSelect }: Props) {
  const { t } = useTranslation()
  const list = useQuery(trpc.pipelines.list.queryOptions())
  const defaults = useDefaultPipeline()
  const ensure = useMutation(trpc.pipelines.ensure.mutationOptions({ onSuccess: invalidateRecords }))
  const restore = useMutation(trpc.pipelines.restore.mutationOptions())
  const changes = usePipelineChanges()
  const mounted = useMounted()
  const [adding, setAdding] = useState(false)
  const [deleting, setDeleting] = useState<string>()

  const empty = list.data?.length === 0
  // A workspace gets its first pipeline when somebody first looks for one.
  useEffect(() => {
    if (empty && ensure.isIdle) ensure.mutate(defaults())
  })

  const current = list.data?.find((p) => p.id === selected) ?? list.data?.[0]
  if (!current) {
    const failed = list.isError || ensure.isError
    if (!failed) return <PipelineSkeleton />
    return (
      <LoadError
        message={t('pipeline.loadFailed')}
        retry={t('pipeline.retry')}
        onRetry={() => {
          ensure.reset()
          void list.refetch()
        }}
      />
    )
  }

  async function remove({ id, name }: Pipeline) {
    try {
      // The URL may go on naming it: the first pipeline is shown meanwhile, and Undo brings this one back.
      await changes.remove.mutateAsync({ id })
    } catch {
      return
    }
    undoToast(t('pipeline.deleted', { name }), {
      undo: t('pipeline.undo'),
      failed: t('pipeline.restoreFailed'),
      run: async () => {
        await restore.mutateAsync({ id })
        await invalidateRecords()
        // Selecting is a navigation: it must not pull back someone who has left this screen.
        if (mounted.current) onSelect(id)
      },
    })
  }

  // A stage still being added can neither take deals nor count as the one that stays.
  const stages = current.stages.filter((s) => !isPending(s))
  const stage = stages.find((s) => s.id === deleting)

  return (
    <>
      <PipelineBar
        pipelines={list.data ?? []}
        current={current}
        onSelect={onSelect}
        onAdd={() => setAdding(true)}
        onRename={(name) => changes.rename.mutateAsync({ id: current.id, name })}
        onDelete={() => void remove(current)}
      />

      <section className="mt-4 rounded-xl border border-line bg-surface p-3 sm:p-4">
        <h3 className="mb-3 font-semibold">{t('pipeline.stages')}</h3>
        <StageList
          key={current.id}
          stages={current.stages}
          onUpdate={(change) => changes.updateStage.mutateAsync(change)}
          onReorder={(stageIds) => changes.reorder.mutate({ pipelineId: current.id, stageIds })}
          onDelete={(target) => {
            if (stages.length < 2) toast.error(t('pipeline.errors.LAST_STAGE'))
            else setDeleting(target.id)
          }}
        />
        <AddStage
          key={`add-${current.id}`}
          onAdd={(added) => changes.addStage.mutateAsync({ ...added, pipelineId: current.id })}
        />
      </section>
      <p className="mt-3 text-xs text-muted">{t('pipeline.hint')}</p>

      {stage && (
        <DeleteStageDialog
          stage={stage}
          others={stages.filter((s) => s.id !== stage.id)}
          onClose={() => setDeleting(undefined)}
          onDelete={(input) => changes.deleteStage.mutate(input)}
        />
      )}
      <NewPipelineDialog open={adding} onOpenChange={setAdding} onCreated={onSelect} />
    </>
  )
}
