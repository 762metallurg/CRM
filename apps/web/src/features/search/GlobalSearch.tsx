import { Search } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { isSearchOpen, loadSearchDialog, setSearchOpen, useSearchOpen } from './store.ts'

// Loaded only when search is first opened, to keep the first screen small.
const SearchDialog = lazy(loadSearchDialog)

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent)

/** Safari has no `requestIdleCallback`. */
function whenIdle(run: () => void) {
  if ('requestIdleCallback' in window) {
    const id = requestIdleCallback(run, { timeout: 2000 })
    return () => cancelIdleCallback(id)
  }
  const id = setTimeout(run, 500)
  return () => clearTimeout(id)
}

const trigger = {
  onClick: () => setSearchOpen(true),
  onPointerEnter: () => void loadSearchDialog(),
  onFocus: () => void loadSearchDialog(),
  'aria-haspopup': 'dialog',
} as const

/** For the phone header, which has room for an icon only. */
export function SearchButton() {
  const { t } = useTranslation()
  return (
    <Button variant="ghost" size="icon" aria-label={t('search.open')} {...trigger}>
      <Search size={20} aria-hidden />
    </Button>
  )
}

/** The search entry in the sidebar and its Ctrl/Cmd+F (or K) dialog. Render it once: it owns the shortcut. */
export function GlobalSearch() {
  const { t } = useTranslation()
  const open = useSearchOpen()
  const [needed, setNeeded] = useState(false)
  // Stays mounted after the first use, so that closing can put focus back.
  if (open && !needed) setNeeded(true)

  // Fetched and mounted, still closed, once the browser has nothing better to do. A dialog first mounted by the
  // shortcut would wait for its code, and React then holds back the reveal for a further moment.
  useEffect(
    () =>
      whenIdle(() => {
        // A failed load is left for the first real use to report.
        loadSearchDialog().then(
          () => setNeeded(true),
          () => {},
        )
      }),
    [],
  )

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
      // `code` is the physical key: on a Ukrainian layout `key` is "а" for F and "л" for K.
      const pressed = (code: string, key: string) => event.code === code || event.key.toLowerCase() === key
      const find = pressed('KeyF', 'f')
      if (!find && !pressed('KeyK', 'k')) return
      const open = isSearchOpen()
      // Search may go over the record panel, but not over a form or the import, which it would break.
      const blocked = !open && document.querySelector('[role="dialog"]:not([data-record-panel])') !== null
      // Ctrl+F is left to the browser when search cannot use it, so find-in-page stays reachable.
      if (find && (open || blocked)) return
      event.preventDefault()
      if (!event.repeat && !blocked) setSearchOpen(!open)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('keydown', onKeyDown)
      setSearchOpen(false)
    }
  }, [])

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="justify-start font-normal text-muted"
        aria-keyshortcuts={isMac ? 'Meta+F Meta+K' : 'Control+F Control+K'}
        {...trigger}
      >
        <Search size={16} aria-hidden />
        {t('search.open')}
        <kbd aria-hidden className="ml-auto font-sans text-xs">
          {isMac ? '⌘ F' : 'Ctrl F'}
        </kbd>
      </Button>
      {needed && (
        <Suspense>
          <SearchDialog />
        </Suspense>
      )}
    </>
  )
}
