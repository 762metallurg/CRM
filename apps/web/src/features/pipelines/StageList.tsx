import { closestCenter, DndContext, KeyboardSensor, PointerSensor, useSensor, useSensors } from '@dnd-kit/core'
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from '@dnd-kit/sortable'
import { GripVertical } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { cn } from '../../lib/cn.ts'
import { ActionMenu } from './ActionMenu.tsx'
import { isPending, type Stage } from './data.ts'
import { EditField, parseName, parseProbability } from './EditField.tsx'

interface Props {
  stages: Stage[]
  onUpdate: (change: { id: string; name?: string; probability?: number }) => Promise<unknown>
  onReorder: (stageIds: string[]) => void
  onDelete: (stage: Stage) => void
}

/** The stages of a pipeline, reordered by dragging the handle, with the keyboard on it, or from the menu. */
export function StageList({ stages, onUpdate, onReorder, onDelete }: Props) {
  const { t } = useTranslation()
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  )
  const ids = stages.map((s) => s.id)
  // An order that leaves out a stage still being added would be refused.
  const fixed = stages.length < 2 || stages.some(isPending)

  const move = (from: number, to: number) => onReorder(arrayMove(ids, from, to))

  const place = (activeId: unknown, overId: unknown) => ({
    name: stages.find((s) => s.id === activeId)?.name ?? '',
    position: ids.indexOf(String(overId)) + 1,
    total: ids.length,
  })

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      accessibility={{
        screenReaderInstructions: { draggable: t('pipeline.dragHelp') },
        announcements: {
          onDragStart: ({ active }) => t('pipeline.dragStart', place(active.id, active.id)),
          // Picking up is followed at once by "over itself", which must not talk over the first message.
          onDragOver: ({ active, over }) =>
            over
              ? t(over.id === active.id ? 'pipeline.dragStart' : 'pipeline.dragOver', place(active.id, over.id))
              : undefined,
          onDragEnd: ({ active, over }) => t('pipeline.dragEnd', place(active.id, over?.id ?? active.id)),
          onDragCancel: ({ active }) => t('pipeline.dragCancel', place(active.id, active.id)),
        },
      }}
      onDragEnd={({ active, over }) => {
        if (over && over.id !== active.id) move(ids.indexOf(String(active.id)), ids.indexOf(String(over.id)))
      }}
    >
      <SortableContext items={ids} strategy={verticalListSortingStrategy}>
        <ul className="flex flex-col gap-3 sm:gap-2.5">
          {stages.map((stage, index) => (
            <StageRow
              key={stage.id}
              stage={stage}
              fixed={fixed}
              first={index === 0}
              last={index === stages.length - 1}
              onUpdate={onUpdate}
              onMove={(by) => move(index, index + by)}
              onDelete={() => onDelete(stage)}
            />
          ))}
        </ul>
      </SortableContext>
    </DndContext>
  )
}

function StageRow({
  stage,
  fixed,
  first,
  last,
  onUpdate,
  onMove,
  onDelete,
}: {
  stage: Stage
  fixed: boolean
  first: boolean
  last: boolean
  onUpdate: Props['onUpdate']
  onMove: (by: -1 | 1) => void
  onDelete: () => void
}) {
  const { t } = useTranslation()
  const pending = isPending(stage)
  const { attributes, listeners, setNodeRef, setActivatorNodeRef, transform, transition, isDragging } = useSortable({
    id: stage.id,
    disabled: fixed,
    attributes: { roleDescription: t('pipeline.sortable') },
  })

  return (
    <li
      ref={setNodeRef}
      // Rows move up and down only.
      style={{ transform: transform ? `translate3d(0, ${transform.y}px, 0)` : undefined, transition }}
      className={cn(
        'grid grid-cols-[auto_minmax(0,1fr)_4.5rem_auto] items-start gap-x-2 rounded-lg bg-surface sm:grid-cols-[auto_minmax(0,1fr)_5.5rem_5.5rem_auto] sm:gap-x-3',
        isDragging && 'relative z-10 shadow-lg',
      )}
    >
      <button
        type="button"
        ref={setActivatorNodeRef}
        {...attributes}
        {...listeners}
        aria-label={t('pipeline.drag', { name: stage.name })}
        className="flex h-10 w-6 cursor-grab touch-none items-center justify-center rounded-md text-muted hover:text-ink aria-disabled:cursor-default aria-disabled:opacity-40"
      >
        <GripVertical size={16} aria-hidden />
      </button>
      <EditField
        aria-label={t('pipeline.stageName', { name: stage.name })}
        value={stage.name}
        maxLength={100}
        disabled={pending}
        parse={parseName}
        invalid={t('pipeline.nameRequired')}
        onSave={(name) => onUpdate({ id: stage.id, name })}
      />
      <EditField
        aria-label={t('pipeline.probability', { name: stage.name })}
        value={`${stage.probability}%`}
        inputMode="numeric"
        maxLength={4}
        disabled={pending}
        parse={(draft) => {
          const parsed = parseProbability(draft)
          return parsed === null ? null : `${parsed}%`
        }}
        invalid={t('pipeline.probabilityInvalid')}
        onFocus={(event) => event.target.select()}
        onSave={(value) => onUpdate({ id: stage.id, probability: Number(value.slice(0, -1)) })}
      />
      <span className="col-start-2 row-start-2 mt-1 text-xs text-muted sm:col-start-4 sm:row-start-1 sm:mt-0 sm:flex sm:h-10 sm:items-center">
        {t('pipeline.dealCount', { count: stage.dealCount })}
      </span>
      <div className="col-start-4 row-start-1 flex h-10 items-center sm:col-start-5">
        <ActionMenu
          label={t('pipeline.stageActions', { name: stage.name })}
          disabled={pending}
          actions={[
            { label: t('pipeline.moveUp'), run: () => onMove(-1), disabled: fixed || first },
            { label: t('pipeline.moveDown'), run: () => onMove(1), disabled: fixed || last },
            { label: t('pipeline.deleteStage'), run: onDelete, danger: true },
          ]}
        />
      </div>
    </li>
  )
}
