import { useSyncExternalStore } from 'react'

export type Theme = 'light' | 'dark'

// The class on <html> is the only copy of the theme, so every toggle reads the same value.
const listeners = new Set<() => void>()

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

const getTheme = (): Theme => (document.documentElement.classList.contains('dark') ? 'dark' : 'light')

function setTheme(next: Theme) {
  document.documentElement.classList.toggle('dark', next === 'dark')
  localStorage.setItem('theme', next)
  for (const listener of listeners) listener()
}

export const useTheme = () => [useSyncExternalStore(subscribe, getTheme), setTheme] as const
