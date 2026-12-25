import { Search } from 'lucide-react'
import { lazy, Suspense, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Button } from '../../components/ui/button.tsx'
import { isSearchOpen, loadSearchDialog, setSearchOpen, useSearchOpen } from './store.ts'

// Loaded only when search is first opened, to keep the first screen small.
const SearchDialog = lazy(loadSearchDialog)

const isMac = /Mac|iPhone|iPad/.test(navigator.userAgent)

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

/** The search entry in the sidebar and its Ctrl/Cmd+K dialog. Render it once: it owns the shortcut. */
export function GlobalSearch() {
  const { t } = useTranslation()
  const open = useSearchOpen()
  const [needed, setNeeded] = useState(false)
  // Stays mounted after the first use, so that closing can put focus back.
  if (open && !needed) setNeeded(true)

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      // `code` is the physical key: on a Ukrainian layout `key` is "л".
      const isK = event.code === 'KeyK' || event.key.toLowerCase() === 'k'
      if (!isK || !(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return
      event.preventDefault()
      if (!event.repeat) setSearchOpen(!isSearchOpen())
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
        aria-keyshortcuts={isMac ? 'Meta+K' : 'Control+K'}
        {...trigger}
      >
        <Search size={16} aria-hidden />
        {t('search.open')}
        <kbd aria-hidden className="ml-auto font-sans text-xs">
          {isMac ? '⌘ K' : 'Ctrl K'}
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
