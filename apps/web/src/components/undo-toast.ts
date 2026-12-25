import { toast } from 'sonner'

/** Says what just happened and offers to take it back, instead of asking beforehand. */
export function undoToast(
  message: string,
  { undo, failed, run, toasterId }: { undo: string; failed: string; run: () => Promise<unknown>; toasterId?: string },
) {
  toast(message, {
    toasterId,
    duration: 10_000,
    action: { label: undo, onClick: () => void run().catch(() => toast.error(failed, { toasterId })) },
  })
}
