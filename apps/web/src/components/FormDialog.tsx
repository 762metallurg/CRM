import { TriangleAlert, X } from 'lucide-react'
import { Dialog } from 'radix-ui'
import type { FormEvent, ReactNode } from 'react'
import { useReturnFocus } from './return-focus.ts'
import { Button } from './ui/button.tsx'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  title: string
  submit: string
  cancel: string
  close: string
  onCancel: () => void
  onSubmit: () => void
  busy: boolean
  error?: string
  children: ReactNode
}

/** A short creation form. Closing keeps what was typed (the caller owns it); Cancel discards it. */
export function FormDialog(props: Props) {
  const returnFocus = useReturnFocus()
  function submit(event: FormEvent) {
    event.preventDefault()
    if (!props.busy) props.onSubmit()
  }

  return (
    <Dialog.Root open={props.open} onOpenChange={props.onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          onCloseAutoFocus={returnFocus.onCloseAutoFocus}
          // Typing starts in the first field, not on the close button above it.
          onOpenAutoFocus={(event) => {
            returnFocus.onOpenAutoFocus()
            const field = (event.currentTarget as HTMLElement).querySelector<HTMLElement>('input, select, textarea')
            if (!field) return
            event.preventDefault()
            field.focus()
          }}
          // Esc first closes an open list of suggestions, and only then the form.
          onEscapeKeyDown={(event) => {
            if (document.activeElement?.getAttribute('aria-expanded') === 'true') event.preventDefault()
          }}
          className="fixed inset-0 z-40 overflow-y-auto bg-surface p-4 sm:inset-auto sm:top-1/2 sm:left-1/2 sm:max-h-[calc(100dvh-2rem)] sm:w-[calc(100vw-2rem)] sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-xl sm:border sm:border-line sm:p-6"
        >
          <div className="flex items-center justify-between gap-2">
            <Dialog.Title className="text-lg font-semibold">{props.title}</Dialog.Title>
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label={props.close}>
                <X size={18} aria-hidden />
              </Button>
            </Dialog.Close>
          </div>
          {/* The form says what is wrong itself, in the app's language. */}
          <form noValidate onSubmit={submit} className="mt-3 flex flex-col gap-3">
            {props.error && (
              <p role="alert" className="flex items-center gap-2 rounded-lg bg-danger/10 p-3 text-sm text-danger">
                <TriangleAlert size={16} aria-hidden className="shrink-0" />
                {props.error}
              </p>
            )}
            {props.children}
            <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button variant="outline" onClick={props.onCancel}>
                {props.cancel}
              </Button>
              <Button type="submit" disabled={props.busy}>
                {props.submit}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
