import { useRef } from 'react'

/**
 * Radix returns focus only to a `Dialog.Trigger`. Dialogs opened from state or the URL have none, so this
 * remembers where focus was. Spread the result on `Dialog.Content`.
 */
export function useReturnFocus() {
  const opener = useRef<Element | null>(null)
  return {
    /** Runs before the dialog takes focus. */
    onOpenAutoFocus: () => {
      opener.current = document.activeElement
    },
    onCloseAutoFocus: (event: Event) => {
      event.preventDefault()
      const from = opener.current
      // The opener may be gone, as a deleted row is: then start again from the page's content.
      const usable = from instanceof HTMLElement && from.isConnected && from !== document.body
      const target = usable ? from : document.getElementById('content')
      target?.focus({ preventScroll: true })
    },
  }
}
