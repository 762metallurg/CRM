import { Link, useRouter } from '@tanstack/react-router'
import {
  BarChart3,
  Building2,
  CircleCheck,
  Inbox,
  Kanban,
  LogOut,
  Menu,
  Settings,
  Sun,
  Users,
  X,
  Zap,
} from 'lucide-react'
import { Dialog } from 'radix-ui'
import { type ComponentProps, type ReactNode, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Toaster } from 'sonner'
import { GlobalSearch, SearchButton } from '../features/search/GlobalSearch.tsx'
import { queryClient } from '../lib/trpc.ts'
import { LanguageSwitcher, ThemeToggle } from './Preferences.tsx'
import { Button } from './ui/button.tsx'

const primary = [
  { to: '/', key: 'today', icon: Sun },
  { to: '/inbox', key: 'inbox', icon: Inbox },
  { to: '/deals', key: 'deals', icon: Kanban },
  { to: '/contacts', key: 'contacts', icon: Users },
  { to: '/companies', key: 'companies', icon: Building2 },
  { to: '/tasks', key: 'tasks', icon: CircleCheck },
  { to: '/reports', key: 'reports', icon: BarChart3 },
] as const

const secondary = [
  { to: '/automations', key: 'automations', icon: Zap },
  { to: '/settings', key: 'settings', icon: Settings },
] as const

function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation()
  const router = useRouter()
  const [signOutFailed, setSignOutFailed] = useState(false)

  async function signOut() {
    setSignOutFailed(false)
    try {
      // Loaded on demand to keep the first screen small.
      const { authClient } = await import('../lib/auth.ts')
      const { error } = await authClient.signOut()
      // The session is still valid, so do not look signed out.
      if (error) return setSignOutFailed(true)
    } catch {
      return setSignOutFailed(true)
    }
    queryClient.clear()
    await router.navigate({ to: '/login' })
  }

  const items = (list: typeof primary | typeof secondary) =>
    list.map(({ to, key, icon: Icon }) => (
      <li key={to}>
        <Link
          to={to}
          onClick={onNavigate}
          activeOptions={{ exact: to === '/' }}
          className="flex min-h-9 items-center gap-3 rounded-lg px-3 text-sm text-muted hover:bg-accent-soft hover:text-ink"
          activeProps={{ className: 'bg-accent-soft font-medium !text-ink' }}
        >
          <Icon size={18} aria-hidden />
          {t(`nav.${key}`)}
        </Link>
      </li>
    ))

  return (
    <nav aria-label={t('nav.main')} className="flex flex-1 flex-col gap-1">
      <ul className="flex flex-col gap-0.5">{items(primary)}</ul>
      <ul className="mt-auto flex flex-col gap-0.5">{items(secondary)}</ul>
      <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
        <LanguageSwitcher />
        <ThemeToggle />
      </div>
      <Button variant="ghost" size="sm" className="justify-start" onClick={() => void signOut()}>
        <LogOut size={18} aria-hidden />
        {t('auth.signOut')}
      </Button>
      {signOutFailed && (
        <p role="alert" className="px-3 text-sm text-danger">
          {t('auth.signOutFailed')}
        </p>
      )}
    </nav>
  )
}

// Passes props on: the menu dialog names itself by putting its title id on this element.
const Brand = (props: ComponentProps<'span'>) => (
  <span {...props} className="px-3 text-lg font-semibold tracking-tight">
    Nytka
  </span>
)

export function AppShell({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const [menuOpen, setMenuOpen] = useState(false)

  return (
    <div className="min-h-dvh md:grid md:grid-cols-[15rem_1fr]">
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
        <Dialog.Root open={menuOpen} onOpenChange={setMenuOpen}>
          <Dialog.Trigger asChild>
            <Button variant="ghost" size="icon" aria-label={t('nav.open')}>
              <Menu size={20} aria-hidden />
            </Button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 bg-black/40" />
            <Dialog.Content
              aria-describedby={undefined}
              className="fixed inset-y-0 left-0 flex w-64 flex-col gap-4 overflow-y-auto bg-surface p-3"
            >
              <div className="flex items-center justify-between">
                <Dialog.Title asChild>
                  <Brand />
                </Dialog.Title>
                <Dialog.Close asChild>
                  <Button variant="ghost" size="icon" aria-label={t('nav.close')}>
                    <X size={20} aria-hidden />
                  </Button>
                </Dialog.Close>
              </div>
              <Navigation onNavigate={() => setMenuOpen(false)} />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      </header>

      <main id="content" tabIndex={-1} className="outline-none mx-auto w-full min-w-0 max-w-7xl p-4 md:p-8">
        {children}
      </main>
      {/* Messages with an Undo button, used instead of confirmation dialogs. */}
      <Toaster position="bottom-center" />
    </div>
  )
}
