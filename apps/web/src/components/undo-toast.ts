import { toast } from 'sonner'

/** Says what just happened and offers to take it back, instead of asking beforehand. */
export function undoToast(
  message: string,
  { undo, failed, run }: { undo: string; failed: string; run: () => Promise<unknown> },
) {
  toast(message, {
    duration: 10_000,
    action: { label: undo, onClick: () => void run().catch(() => toast.error(failed)) },
  })
}
