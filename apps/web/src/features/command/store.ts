// What the command menu and the shortcuts open: a creation form, or the list of shortcuts.
import { useSyncExternalStore } from 'react'

export type CreateKind = 'deal' | 'contact' | 'company' | 'task' | 'email'

interface State {
  /** The form last asked for. Forms stay mounted after their first use, and keep what was typed. */
  asked: CreateKind[]
  open: CreateKind | 'help' | null
}

let state: State = { asked: [], open: null }
const listeners = new Set<() => void>()

function set(next: State) {
  state = next
  for (const listener of listeners) listener()
}

export const openCreate = (kind: CreateKind) =>
  set({ asked: state.asked.includes(kind) ? state.asked : [...state.asked, kind], open: kind })
export const openHelp = () => set({ ...state, open: 'help' })
export const closeCommand = () => set({ ...state, open: null })

const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export const useCommandState = () => useSyncExternalStore(subscribe, () => state)

/** Loaded with the command menu, so that choosing from it opens at once. */
export const loadCommandDialogs = () => import('./Dialogs.tsx')
