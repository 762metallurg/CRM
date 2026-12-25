import { useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button.tsx'
import { ActionMenu } from './ActionMenu.tsx'
import type { Pipeline } from './data.ts'
import { inputClass } from './EditField.tsx'

interface Props {
  pipelines: Pipeline[]
  current: Pipeline
  onSelect: (id: string) => void
  onAdd: () => void
  onRename: (name: string) => Promise<unknown>
  onDelete: () => void
}

/** Which pipeline is shown, and what can be done with it. */
export function PipelineBar({ pipelines, current, onSelect, onAdd, onRename, onDelete }: Props) {
  const { t } = useTranslation()
  const [draft, setDraft] = useState<string | null>(null)
  const select = useRef<HTMLSelectElement>(null)
  const backToSelect = useRef(false)

  useEffect(() => {
    if (draft !== null || !backToSelect.current) return
    backToSelect.current = false
    select.current?.focus()
  }, [draft])

  async function commit(byKeyboard: boolean) {
    if (draft === null) return
    const name = draft.trim()
    backToSelect.current = byKeyboard
    setDraft(null)
    if (!name || name === current.name) return
    try {
      await onRename(name)
    } catch {
      setDraft((now) => now ?? draft)
    }
  }

  function remove() {
    // The server refuses these too; saying why beats a greyed-out item that says nothing.
    if (current.stages.some((s) => s.dealCount > 0)) toast.error(t('pipeline.errors.PIPELINE_HAS_DEALS'))
    else if (pipelines.length < 2) toast.error(t('pipeline.errors.LAST_PIPELINE'))
    else onDelete()
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="flex min-w-0 flex-[1_1_14rem] items-center gap-1 sm:max-w-xs">
        {draft === null ? (
          <select
            ref={select}
            aria-label={t('pipeline.pipeline')}
            className={inputClass}
            value={current.id}
            onChange={(event) => onSelect(event.target.value)}
          >
            {pipelines.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        ) : (
          <input
            // biome-ignore lint/a11y/noAutofocus: the field appears because the user asked to rename.
            autoFocus
            aria-label={t('pipeline.renameLabel')}
            className={inputClass}
            value={draft}
            maxLength={100}
            autoComplete="off"
            onFocus={(event) => event.target.select()}
            onChange={(event) => setDraft(event.target.value)}
            onBlur={() => void commit(false)}
            onKeyDown={(event) => {
              if (event.nativeEvent.isComposing) return
              if (event.key === 'Enter') {
                event.preventDefault()
                void commit(true)
              } else if (event.key === 'Escape') {
                event.preventDefault()
                backToSelect.current = true
                setDraft(null)
              }
            }}
          />
        )}
        <ActionMenu
          label={t('pipeline.actions')}
          actions={[
            { label: t('pipeline.rename'), run: () => setDraft(current.name) },
            { label: t('pipeline.delete'), run: remove, danger: true },
          ]}
        />
      </div>
      <Button variant="outline" className="ml-auto" onClick={onAdd}>
        {t('pipeline.add')}
      </Button>
    </div>
  )
}
