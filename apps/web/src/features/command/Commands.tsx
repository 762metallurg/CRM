import { lazy, Suspense, useEffect } from 'react'
import { hasBlockingDialog, isTyping, letterOf, singleKeysEnabled } from '../../lib/shortcuts.ts'
import { setSearchOpen } from '../search/store.ts'
import { closeCommand, loadCommandDialogs, openHelp, useCommandState } from './store.ts'

const Dialogs = lazy(loadCommandDialogs)

/** C creates, / searches, ? lists the shortcuts. Render once. */
export function Commands() {
  const { open, asked } = useCommandState()

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.ctrlKey || event.metaKey || event.altKey || event.defaultPrevented || event.repeat) return
      // A Ukrainian layout types "." and "," on the key that has "/" and "?".
      const slash = event.code === 'Slash'
      const run =
        event.key === '?' || (slash && event.key === ',')
          ? openHelp
          : event.key === '/' || (slash && event.key === '.')
            ? () => setSearchOpen(true)
            : letterOf(event) === 'c' && !event.shiftKey
              ? () => setSearchOpen(true, 'create')
              : null
      if (!run || !singleKeysEnabled() || isTyping(event.target) || hasBlockingDialog()) return
      event.preventDefault()
      run()
    }
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('keydown', onKeyDown)
      closeCommand()
    }
  }, [])

  if (!open && asked.length === 0) return null
  return (
    <Suspense>
      <Dialogs />
    </Suspense>
  )
}
