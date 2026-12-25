import { TriangleAlert } from 'lucide-react'
import { Button } from './ui/button.tsx'

/** What went wrong and what to do, where the content would have been. */
export function LoadError({ message, retry, onRetry }: { message: string; retry: string; onRetry: () => void }) {
  return (
    <div role="alert" className="mt-4 flex flex-col items-center gap-3 rounded-xl border border-line bg-surface p-10">
      <TriangleAlert size={24} aria-hidden className="text-danger" />
      <p className="text-center text-sm">{message}</p>
      <Button onClick={onRetry}>{retry}</Button>
    </div>
  )
}
