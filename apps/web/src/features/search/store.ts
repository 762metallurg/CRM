// The sidebar entry, the phone header button and the keyboard shortcuts all open the same dialog.
import { useSyncExternalStore } from 'react'

let open = false
/** `create` offers only new records: what the C key opens. */
let mode: 'all' | 'create' = 'all'
let opener: HTMLElement | null = null
const listeners = new Set<() => void>()

export function setSearchOpen(next: boolean, as: typeof mode = 'all') {
  if (next === open) return
  if (next) mode = as
  if (next) opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
  open = next
  for (const listener of listeners) listener()
}

export const isSearchOpen = () => open

export const searchMode = () => mode

/** Where focus was before the dialog took it. */
export const searchOpener = () => opener

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useSearchOpen = () => useSyncExternalStore(subscribe, isSearchOpen)

/** Fetched as soon as the pointer or focus nears a button, so opening feels immediate. */
export const loadSearchDialog = () => import('./SearchDialog.tsx')
