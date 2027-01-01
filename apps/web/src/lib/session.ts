import { useSyncExternalStore } from 'react'

// Whether the session ended under an open app. Outside React, as the query client is what finds out.
let ended = false
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => void listeners.delete(listener)
}

export function setSessionEnded(next: boolean) {
  ended = next
  for (const listener of listeners) listener()
}

export const useSessionEnded = () => useSyncExternalStore(subscribe, () => ended)
