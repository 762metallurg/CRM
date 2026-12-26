import { type GoogleConnectResult, type Locale, mailHistoryDays } from '@nytka/shared/constants'
import { useMutation, useQuery } from '@tanstack/react-query'
import { Check, CircleCheck, RefreshCw, TriangleAlert, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { FormDialog } from '../../components/FormDialog.tsx'
import { LoadError } from '../../components/LoadError.tsx'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { formatWhen } from '../../lib/format.ts'
import { trpc } from '../../lib/trpc.ts'
import { Card } from './Card.tsx'
import { type GoogleStatus, invalidateMessaging } from './data.ts'

const features = ['mailRead', 'mailSend', 'calendar'] as const
/** How long "Check now" waits for the check to report before it stops asking. */
const checkTimeoutMs = 30_000

type Account = NonNullable<GoogleStatus['account']>

interface Props {
  owner: boolean
  result: GoogleConnectResult | undefined
  onDismissResult: () => void
}

/** The workspace's one Google account: connecting it, what it may do, and how the checks went. */
export function GoogleCard({ owner, result, onDismissResult }: Props) {
  const { t } = useTranslation()
  /** The time of the last check when "Check now" was pressed; undefined when nothing is awaited. */
  const [since, setSince] = useState<string | null>()
  const status = useQuery(
    trpc.google.status.queryOptions(undefined, {
      refetchOnMount: 'always',
      // A check runs in the background and raises no event: ask until it has reported.
      refetchInterval: (query) => {
        const account = query.state.data?.account
        const first = !!account && !account.needsReconnect && !account.lastSyncedAt && !account.mailError
        return first || since !== undefined ? 2000 : false
      },
    }),
  )
  const account = status.data?.account
  const checking = since !== undefined && !!account && account.lastSyncedAt === since && !account.needsReconnect

  useEffect(() => {
    if (since !== undefined && !checking) setSince(undefined)
  }, [since, checking])
  useEffect(() => {
    if (since === undefined) return
    const timer = setTimeout(() => setSince(undefined), checkTimeoutMs)
    return () => clearTimeout(timer)
  }, [since])

  return (
    <Card title={t('integrations.google.title')}>
      {result && <Result result={result} onDismiss={onDismissResult} />}
      <p className="mt-1 text-sm text-muted">{t('integrations.google.about')}</p>

      {!status.data ? (
        status.isError ? (
          <LoadError
            message={t('integrations.loadFailed')}
            retry={t('integrations.retry')}
            onRetry={() => void status.refetch()}
          />
        ) : (
          <div role="status" className="mt-3 h-10 rounded-lg bg-line motion-safe:animate-pulse">
            <span className="sr-only">{t('integrations.loading')}</span>
          </div>
        )
      ) : (
        <>
          {!status.data.available && (
            <p className="mt-3 text-sm">
              {t('integrations.google.off')} {owner && t('integrations.google.offOwner')}
            </p>
          )}
          {account ? (
            <Connected
              account={account}
              available={status.data.available}
              owner={owner}
              checking={checking}
              onCheck={() => setSince(account.lastSyncedAt)}
              onCheckFailed={() => setSince(undefined)}
            />
          ) : (
            status.data.available && <NotConnected owner={owner} />
          )}
        </>
      )}
    </Card>
  )
}

function Result({ result, onDismiss }: { result: GoogleConnectResult; onDismiss: () => void }) {
  const { t } = useTranslation()
  const good = result === 'connected'
  const Icon = good ? CircleCheck : TriangleAlert
  return (
    <div
      role={good ? 'status' : 'alert'}
      className={cn(
        'mt-3 flex items-start gap-2 rounded-lg p-3 text-sm',
        good ? 'bg-accent-soft' : 'bg-danger/10 text-danger',
      )}
    >
      <Icon size={16} aria-hidden className="mt-0.5 shrink-0" />
      <p className="min-w-0 flex-1">{t(`integrations.google.results.${result}`)}</p>
      <button
        type="button"
        aria-label={t('integrations.google.dismiss')}
        className="-m-1.5 flex size-8 shrink-0 items-center justify-center rounded-md"
        onClick={onDismiss}
      >
        <X size={14} aria-hidden />
      </button>
    </div>
  )
}

/** A plain link: connecting leaves the app for Google's own pages. */
function ConnectLink({ label }: { label: string }) {
  return (
    <a
      href="/oauth/google/start"
      className="inline-flex min-h-10 items-center rounded-lg bg-accent px-4 text-sm font-medium text-accent-ink hover:opacity-90"
    >
      {label}
    </a>
  )
}

function NotConnected({ owner }: { owner: boolean }) {
  const { t } = useTranslation()
  return (
    <div className="mt-3 flex flex-col items-start gap-3 border-t border-line pt-3 text-sm">
      <p className="font-medium">{t('integrations.notConnected')}</p>
      <ul className="list-disc space-y-1 pl-5">
        <li>{t('integrations.google.listed')}</li>
        <li>{t('integrations.google.shared')}</li>
        <li>{t('integrations.google.scope', { count: mailHistoryDays })}</li>
      </ul>
      {owner ? (
        <>
          <p className="text-muted">{t('integrations.google.warning')}</p>
          <ConnectLink label={t('integrations.google.connect')} />
        </>
      ) : (
        <p className="text-muted">{t('integrations.google.askOwner')}</p>
      )}
    </div>
  )
}

function Connected({
  account,
  available,
  owner,
  checking,
  onCheck,
  onCheckFailed,
}: {
  account: Account
  available: boolean
  owner: boolean
  checking: boolean
  onCheck: () => void
  onCheckFailed: () => void
}) {
  const { t, i18n } = useTranslation()
  const [leaving, setLeaving] = useState(false)
  const sync = useMutation(
    trpc.google.syncNow.mutationOptions({
      networkMode: 'always',
      onError() {
        onCheckFailed()
        toast.error(t('integrations.google.syncFailed'))
      },
    }),
  )
  const broken = account.needsReconnect
  const partial = features.some((feature) => !account.features[feature])
  const errors = [
    account.mailError && t(`integrations.google.mailError.${account.mailError === 'BLOCKED' ? 'BLOCKED' : 'other'}`),
    account.calendarError &&
      t(`integrations.google.calendarError.${account.calendarError === 'BLOCKED' ? 'BLOCKED' : 'other'}`),
  ].filter(Boolean)

  return (
    <div className="mt-3 flex flex-col gap-3 border-t border-line pt-3 text-sm">
      <div>
        <p className="font-medium break-words">{account.email}</p>
        <p className="text-muted">
          {t(broken || errors.length ? 'integrations.google.needsAttention' : 'integrations.google.connected')}
          {' · '}
          {account.lastSyncedAt
            ? t('integrations.google.lastSynced', {
                when: formatWhen(account.lastSyncedAt, i18n.language as Locale),
              })
            : t('integrations.google.notSynced')}
        </p>
      </div>

      {available && broken && (
        <p role="alert" className="flex gap-2 rounded-lg bg-danger/10 p-3 text-danger">
          <TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0" />
          {t(owner ? 'integrations.google.needsReconnect' : 'integrations.google.needsReconnectMember')}
        </p>
      )}
      {!broken &&
        errors.map((error) => (
          <p key={error as string} role="alert" className="flex gap-2 rounded-lg bg-warning-soft p-3 text-warning">
            <TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0" />
            {error}
          </p>
        ))}

      <dl aria-label={t('integrations.google.features.label')} className="grid w-fit grid-cols-[auto_auto] gap-x-6">
        {features.map((feature) => {
          const allowed = account.features[feature]
          const Icon = allowed ? Check : X
          return (
            <div key={feature} className="contents">
              <dt className="py-0.5">{t(`integrations.google.features.${feature}`)}</dt>
              <dd className={cn('flex items-center gap-1.5 py-0.5', !allowed && 'text-muted')}>
                <Icon size={14} aria-hidden />
                {t(allowed ? 'integrations.google.allowed' : 'integrations.google.refused')}
              </dd>
            </div>
          )
        })}
      </dl>
      {partial && owner && available && <p className="text-muted">{t('integrations.google.partial')}</p>}
      <p className="text-muted">{t('integrations.google.shared')}</p>

      <div className="flex flex-wrap gap-2">
        {owner && available && (broken || partial) && <ConnectLink label={t('integrations.google.reconnect')} />}
        {owner && available && !broken && (
          <Button
            variant="outline"
            disabled={checking}
            onClick={() => {
              onCheck()
              sync.mutate()
            }}
          >
            <RefreshCw size={16} aria-hidden className={cn(checking && 'motion-safe:animate-spin')} />
            {t(checking ? 'integrations.google.syncing' : 'integrations.google.syncNow')}
          </Button>
        )}
        {owner && (
          <Button variant="outline" aria-haspopup="dialog" onClick={() => setLeaving(true)}>
            {t('integrations.google.disconnect')}
          </Button>
        )}
      </div>
      {leaving && <DisconnectDialog email={account.email} onClose={() => setLeaving(false)} />}
    </div>
  )
}

function DisconnectDialog({ email, onClose }: { email: string; onClose: () => void }) {
  const { t } = useTranslation()
  const disconnect = useMutation(
    trpc.google.disconnect.mutationOptions({
      networkMode: 'always',
      async onSuccess() {
        await invalidateMessaging()
        toast.success(t('integrations.google.disconnected'))
        onClose()
      },
    }),
  )
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('integrations.google.disconnectTitle', { email })}
      submit={t('integrations.google.disconnectSubmit')}
      cancel={t('integrations.cancel')}
      close={t('integrations.close')}
      onCancel={onClose}
      onSubmit={() => disconnect.mutate()}
      busy={disconnect.isPending}
      error={disconnect.isError ? t('integrations.google.disconnectFailed') : undefined}
    >
      <p className="text-sm text-muted">{t('integrations.google.disconnectBody')}</p>
    </FormDialog>
  )
}
