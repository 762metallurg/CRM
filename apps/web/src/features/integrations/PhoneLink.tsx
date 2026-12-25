import { Link } from '@tanstack/react-router'
import { ChevronRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAccounts } from './data.ts'

/** The phone's way to the integrations, with what is connected in a few words. */
export function PhoneIntegrationsLink() {
  const { t } = useTranslation()
  const accounts = useAccounts().data
  const bots = accounts?.filter((a) => a.provider === 'telegram') ?? []
  const google = accounts?.find((a) => a.provider === 'google')
  const state =
    bots.some((a) => a.error) || google?.error
      ? google?.error
        ? 'googleAttention'
        : 'attention'
      : google
        ? bots.length
          ? 'both'
          : 'google'
        : bots.length
          ? 'connected'
          : accounts?.length
            ? 'simulator'
            : 'none'
  return (
    <Link
      to="/settings"
      search={{ section: 'integrations' }}
      className="mt-1 flex min-h-12 items-center justify-between gap-2 rounded-lg text-sm"
    >
      <span>
        <span className="block">{t('integrations.title')}</span>
        {accounts && <span className="block text-muted">{t(`integrations.phone.${state}`)}</span>}
      </span>
      <ChevronRight size={18} aria-hidden />
    </Link>
  )
}
