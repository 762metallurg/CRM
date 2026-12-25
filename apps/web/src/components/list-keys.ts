import { useEffect, useRef } from 'react'
import { isTyping, letterOf, useSingleKeys } from '../lib/shortcuts.ts'

/** J moves down a list and K up. Off while typing or while a dialog or menu is open, and can be turned off. */
export function useListKeys(move: (step: 1 | -1) => void) {
  const enabled = useSingleKeys()
  const latest = useRef(move)
  latest.current = move

  useEffect(() => {
    if (!enabled) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
      const key = letterOf(event)
      if (key !== 'j' && key !== 'k') return
      if (isTyping(event.target)) return
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return
      event.preventDefault()
      latest.current(key === 'j' ? 1 : -1)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [enabled])
}
