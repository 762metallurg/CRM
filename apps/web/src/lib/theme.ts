import { useState } from 'react'

export type Theme = 'light' | 'dark'

export function useTheme() {
  const [theme, setTheme] = useState<Theme>(() =>
    document.documentElement.classList.contains('dark') ? 'dark' : 'light',
  )
  return [
    theme,
    (next: Theme) => {
      document.documentElement.classList.toggle('dark', next === 'dark')
      localStorage.setItem('theme', next)
      setTheme(next)
    },
  ] as const
}
