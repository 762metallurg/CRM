import { lazy, type ReactNode, Suspense, useState } from 'react'
import type { Task, TaskPreset } from '../tasks/data.ts'

// Loaded only when first used: this is the first screen.
const TaskDialog = lazy(() => import('../tasks/TaskDialog.tsx').then((m) => ({ default: m.TaskDialog })))

/** The task form for one list: it edits a task, or starts one with a preset. */
export function useTaskEditor() {
  const [state, setState] = useState<{ open: boolean; task?: Task; preset?: TaskPreset }>()
  const dialog: ReactNode = state && (
    <Suspense>
      <TaskDialog
        open={state.open}
        onOpenChange={(open) => setState((s) => s && { ...s, open })}
        task={state.task}
        preset={state.preset}
      />
    </Suspense>
  )
  return {
    dialog,
    edit: (task: Task) => setState({ open: true, task }),
    add: (preset: TaskPreset) => setState({ open: true, preset }),
  }
}
