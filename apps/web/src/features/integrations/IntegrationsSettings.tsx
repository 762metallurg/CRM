import type { GoogleConnectResult } from '@nytka/shared/constants'
import { useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { LoadError } from '../../components/LoadError.tsx'
import { trpc } from '../../lib/trpc.ts'
import { useAccounts } from './data.ts'
import { GoogleCard } from './GoogleCard.tsx'
import { IntegrationsSkeleton } from './IntegrationsSkeleton.tsx'
import { SimulatorCard } from './SimulatorCard.tsx'
import { TelegramCard } from './TelegramCard.tsx'

interface Props {
  /** How an attempt to connect Google ended, from the address. */
  googleResult?: GoogleConnectResult
  onDismissResult: () => void
}

export default function IntegrationsSettings({ googleResult, onDismissResult }: Props) {
  const { t } = useTranslation()
  const accounts = useAccounts()
  const me = useQuery(trpc.identity.me.queryOptions())

  if (!accounts.data || !me.data) {
    if (!accounts.isError && !me.isError) return <IntegrationsSkeleton />
    return (
      <LoadError
        message={t('integrations.loadFailed')}
        retry={t('integrations.retry')}
        onRetry={() => {
          void accounts.refetch()
          void me.refetch()
        }}
      />
    )
  }

  const owner = me.data.role === 'owner'
  return (
    <div className="flex flex-col gap-4">
      {!owner && <p className="text-sm text-muted">{t('integrations.ownerOnly')}</p>}
      {me.data.demo ? (
        <p className="text-sm text-muted">{t('demo.noAccounts')}</p>
      ) : (
        <>
          <TelegramCard accounts={accounts.data.filter((a) => a.provider === 'telegram')} owner={owner} />
          <GoogleCard owner={owner} result={googleResult} onDismissResult={onDismissResult} />
        </>
      )}
      <SimulatorCard account={accounts.data.find((a) => a.provider === 'simulator')} owner={owner} />
    </div>
  )
}
