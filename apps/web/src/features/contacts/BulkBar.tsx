import { maxBulkIds } from '@nytka/shared/constants'
import { useMutation } from '@tanstack/react-query'
import { DropdownMenu } from 'radix-ui'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button.tsx'
import { undoToast } from '../../components/undo-toast.ts'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { trpc } from '../../lib/trpc.ts'

interface Props {
  selected: { id: string; ownerId: string | null }[]
  members: { id: string; name: string }[]
  /** Clears the selection once the action has removed or changed those rows. */
  onDone: () => void
  onClear: () => void
}

/** The server takes a limited number of ids at once, and more can be selected. */
async function inChunks(ids: string[], run: (chunk: string[]) => Promise<unknown>) {
  for (let at = 0; at < ids.length; at += maxBulkIds) await run(ids.slice(at, at + maxBulkIds))
}

export function BulkBar({ selected, members, onDone, onClear }: Props) {
  const { t } = useTranslation()
  const remove = useMutation(trpc.contacts.delete.mutationOptions())
  const restore = useMutation(trpc.contacts.restore.mutationOptions())
  const assign = useMutation(trpc.contacts.assign.mutationOptions())
  const busy = remove.isPending || assign.isPending

  async function apply(action: () => Promise<unknown>, message: string, undo: () => Promise<unknown>) {
    try {
      await action()
    } catch {
      toast.error(t('contacts.actionFailed'))
      return
    } finally {
      // Also after a failure: earlier chunks may have gone through.
      void invalidateRecords()
    }
    onDone()
    undoToast(message, {
      undo: t('contacts.undo'),
      failed: t('contacts.actionFailed'),
      run: () => undo().finally(invalidateRecords),
    })
  }

  function deleteSelected() {
    const ids = selected.map((row) => row.id)
    void apply(
      () => inChunks(ids, (chunk) => remove.mutateAsync({ ids: chunk })),
      t('contacts.deleted', { count: ids.length }),
      () => inChunks(ids, (chunk) => restore.mutateAsync({ ids: chunk })),
    )
  }

  function assignSelected(ownerId: string | null) {
    const ids = selected.map((row) => row.id)
    // Undo gives every contact back to whoever had it.
    const previous = Map.groupBy(selected, (row) => row.ownerId)
    void apply(
      () => inChunks(ids, (chunk) => assign.mutateAsync({ ids: chunk, ownerId })),
      t('contacts.assigned', { count: ids.length }),
      async () => {
        for (const [owner, rows] of previous)
          await inChunks(
            rows.map((row) => row.id),
            (chunk) => assign.mutateAsync({ ids: chunk, ownerId: owner }),
          )
      },
    )
  }

  const item =
    'flex min-h-8 cursor-pointer items-center rounded-md px-3 text-sm outline-none data-highlighted:bg-accent-soft'

  return (
    <div className="flex flex-wrap items-center gap-2 rounded-t-xl border-b border-line bg-accent-soft px-4 py-2">
      <p role="status" className="mr-2 text-sm font-semibold">
        {t('contacts.selected', { count: selected.length })}
      </p>
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <Button variant="outline" size="sm" disabled={busy}>
            {t('contacts.assign')}
          </Button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content
            align="start"
            sideOffset={4}
            className="z-30 min-w-44 rounded-lg border border-line bg-surface p-1 text-ink shadow-lg"
          >
            {members.map((member) => (
              <DropdownMenu.Item key={member.id} className={item} onSelect={() => assignSelected(member.id)}>
                {member.name}
              </DropdownMenu.Item>
            ))}
            <DropdownMenu.Item className={item} onSelect={() => assignSelected(null)}>
              {t('contacts.noOwner')}
            </DropdownMenu.Item>
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
      <Button variant="ghost" size="sm" disabled={busy} onClick={deleteSelected}>
        {t('contacts.delete')}
      </Button>
      <Button variant="ghost" size="sm" onClick={onClear}>
        {t('contacts.clearSelection')}
      </Button>
      <p className="ml-auto hidden text-xs text-muted sm:block">{t('contacts.undoable')}</p>
    </div>
  )
}
