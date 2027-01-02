import { useRouterState } from '@tanstack/react-router'
import { Menu } from 'lucide-react'
import { lazy, type ReactNode, Suspense, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Toaster } from 'sonner'
import { Assistant } from '../features/assistant/Assistant.tsx'
import { Commands } from '../features/command/Commands.tsx'
import { GlobalSearch, SearchButton } from '../features/search/GlobalSearch.tsx'
import { cn } from '../lib/cn.ts'
import { Brand, Navigation } from './Navigation.tsx'
import { Button } from './ui/button.tsx'
import { useUnreadChats } from './unread.ts'

// With its dialog, loaded only when a small screen asks for it: it is not part of the first screen.
const loadMenu = () => import('./MobileMenu.tsx')
const MobileMenu = lazy(loadMenu)

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const [menuOpen, setMenuOpen] = useState(false)
  const [menuUsed, setMenuUsed] = useState(false)
  // The inbox fills the window and scrolls its columns itself.
  const fill = useRouterState({ select: (s) => s.location.pathname === '/inbox' })
  const unread = useUnreadChats()

  return (
    <div
      className={cn('md:grid md:grid-cols-[15rem_1fr]', fill ? 'flex h-dvh flex-col md:grid-rows-[100%]' : 'min-h-dvh')}
    >
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:fixed focus:z-50 focus:m-2 focus:bg-surface focus:p-2"
      >
        {t('nav.skip')}
      </a>

      <aside className="sticky top-0 hidden h-dvh flex-col gap-4 border-r border-line bg-surface p-3 md:flex">
        <Brand />
        <GlobalSearch />
        <Navigation />
      </aside>

      <header className="flex items-center justify-between border-b border-line bg-surface p-2 md:hidden">
        <Brand />
        <div className="ml-auto">
          <SearchButton />
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="relative"
          aria-label={t('nav.open')}
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          onPointerEnter={() => void loadMenu()}
          onFocus={() => void loadMenu()}
          onClick={() => {
            setMenuUsed(true)
            setMenuOpen(true)
          }}
        >
          <Menu size={20} aria-hidden />
          {unread > 0 && <span aria-hidden className="absolute top-1.5 right-1.5 size-2 rounded-full bg-accent" />}
        </Button>
        {menuUsed && (
          <Suspense>
            <MobileMenu open={menuOpen} onOpenChange={setMenuOpen} />
          </Suspense>
        )}
      </header>

      <main
        id="content"
        tabIndex={-1}
        className={cn('w-full min-w-0 outline-none', fill ? 'min-h-0 flex-1' : 'mx-auto max-w-7xl p-4 md:p-8')}
      >
        {children}
      </main>
      <Commands />
      <Assistant />
      {/* Messages with an Undo button, used instead of confirmation dialogs. */}
      <Toaster position="bottom-center" />
    </div>
  )
}
