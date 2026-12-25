import { useEffect, useRef, useState } from 'react'

const storageKey = 'list-shortcuts'

const isTyping = (target: Element) =>
  target.closest('textarea, select, [contenteditable="true"], input:not([type="checkbox"], [type="radio"])')

/** J moves down a list and K up. Off while typing or while a dialog or menu is open, and can be turned off. */
export function useListKeys(move: (step: 1 | -1) => void) {
  const [enabled, setEnabled] = useState(() => localStorage.getItem(storageKey) !== 'off')
  const latest = useRef(move)
  latest.current = move

  useEffect(() => {
    if (!enabled) return
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented) return
      // On a Ukrainian layout these keys type Cyrillic letters, so fall back to the physical key.
      const key = /^[a-z]$/i.test(event.key) ? event.key.toLowerCase() : event.code.replace('Key', '').toLowerCase()
      if (key !== 'j' && key !== 'k') return
      if (event.target instanceof Element && isTyping(event.target)) return
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return
      event.preventDefault()
      latest.current(key === 'j' ? 1 : -1)
    }
    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [enabled])

  return {
    enabled,
    setEnabled(next: boolean) {
      localStorage.setItem(storageKey, next ? 'on' : 'off')
      setEnabled(next)
    },
  }
}
