import { toast } from 'sonner'

/** Says what just happened and offers to take it back, instead of asking beforehand. */
export function undoToast(
  message: string,
  {
    undo,
    failed,
    run,
    id,
    toasterId,
  }: {
    undo: string
    failed: string
    run: () => Promise<unknown>
    /** A later message with the same id replaces this one. */
    id?: string
    /** For a message raised inside a dialog that has its own toaster. */
    toasterId?: string
  },
) {
  toast(message, {
    id,
    toasterId,
    duration: 10_000,
    action: { label: undo, onClick: () => void run().catch(() => toast.error(failed, { toasterId })) },
  })
}
