import { Link, useRouter } from '@tanstack/react-router'
import { LogOut, Sparkles } from 'lucide-react'
import { type ComponentProps, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAssistantOffered } from '../features/assistant/offered.ts'
import { loadAssistantPanel, openAssistant } from '../features/assistant/store.ts'
import { useIsDemo } from '../lib/role.ts'
import { setSessionEnded } from '../lib/session.ts'
import { queryClient } from '../lib/trpc.ts'
import { primarySections, secondarySections } from './nav.ts'
import { LanguageSwitcher, ThemeToggle } from './Preferences.tsx'
import { Button } from './ui/button.tsx'
import { useUnreadChats } from './unread.ts'

export function Navigation({ onNavigate }: { onNavigate?: () => void }) {
  const { t } = useTranslation()
  const router = useRouter()
  const [signOutFailed, setSignOutFailed] = useState(false)
  const unread = useUnreadChats()
  const demo = useIsDemo()
  const assistant = useAssistantOffered()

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
    // A request that was under way may have been refused in the meantime.
    setSessionEnded(false)
    await router.navigate({ to: '/login' })
  }

  const items = (list: typeof primarySections | typeof secondarySections) =>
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
          {key === 'inbox' && unread > 0 && (
            <span className="ml-auto min-w-5 rounded-full bg-accent px-1.5 text-center text-xs font-semibold text-accent-ink">
              <span aria-hidden>{unread}</span>
              <span className="sr-only">{t('inbox.navUnread', { count: unread })}</span>
            </span>
          )}
        </Link>
      </li>
    ))

  return (
    <nav aria-label={t('nav.main')} className="flex flex-1 flex-col gap-1">
      <ul className="flex flex-col gap-0.5">{items(primarySections)}</ul>
      <ul className="mt-auto flex flex-col gap-0.5">
        {assistant && (
          <li>
            <button
              type="button"
              aria-haspopup="dialog"
              className="flex min-h-9 w-full items-center gap-3 rounded-lg px-3 text-sm text-muted hover:bg-accent-soft hover:text-ink"
              onPointerEnter={() => void loadAssistantPanel()}
              onFocus={() => void loadAssistantPanel()}
              onClick={() => {
                onNavigate?.()
                openAssistant()
              }}
            >
              <Sparkles size={18} aria-hidden />
              {t('assistant.title')}
            </button>
          </li>
        )}
        {items(secondarySections)}
      </ul>
      {demo && <p className="mt-2 rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning">{t('demo.notice')}</p>}
      <div className="mt-2 flex items-center justify-between border-t border-line pt-2">
        <LanguageSwitcher />
        <ThemeToggle />
      </div>
      <Button variant="ghost" size="sm" className="justify-start" onClick={() => void signOut()}>
        <LogOut size={18} aria-hidden />
        {t(demo ? 'demo.leave' : 'auth.signOut')}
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
export const Brand = (props: ComponentProps<'span'>) => (
  <span {...props} className="px-3 text-lg font-semibold tracking-tight">
    Nytka
  </span>
)
