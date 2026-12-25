import { connectTelegramSchema } from '@nytka/shared'
import type { Locale } from '@nytka/shared/constants'
import { useMutation } from '@tanstack/react-query'
import { TriangleAlert } from 'lucide-react'
import { type FormEvent, useRef, useState } from 'react'
import { Trans, useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { FormDialog } from '../../components/FormDialog.tsx'
import { Button } from '../../components/ui/button.tsx'
import { Field } from '../../components/ui/field.tsx'
import { formatWhen } from '../../lib/format.ts'
import { queryClient, trpc } from '../../lib/trpc.ts'
import { Card } from './Card.tsx'
import { type Account, invalidateMessaging } from './data.ts'

const errorCodes = ['INVALID_TOKEN', 'BOT_IN_USE', 'BLOCKED', 'UNAVAILABLE'] as const

export function TelegramCard({ accounts, owner }: { accounts: Account[]; owner: boolean }) {
  const { t } = useTranslation()
  const [leaving, setLeaving] = useState<Account>()
  const broken = accounts.some((a) => a.error)

  return (
    <Card title={t('integrations.telegram.title')}>
      <p className="mt-1 text-sm text-muted">{t('integrations.telegram.about')}</p>

      {accounts.length === 0 && <p className="mt-3 text-sm font-medium">{t('integrations.notConnected')}</p>}
      <ul className="empty:hidden">
        {accounts.map((account) => (
          <AccountRow
            key={account.id}
            account={account}
            owner={owner}
            onDisconnect={owner ? () => setLeaving(account) : undefined}
          />
        ))}
      </ul>

      {/* A broken bot is mended by connecting it again, which replaces its token. */}
      {owner && (accounts.length === 0 || broken) && <ConnectForm again={broken} />}
      {leaving && <DisconnectDialog account={leaving} onClose={() => setLeaving(undefined)} />}
    </Card>
  )
}

function AccountRow({ account, owner, onDisconnect }: { account: Account; owner: boolean; onDisconnect?: () => void }) {
  const { t, i18n } = useTranslation()
  return (
    <li className="mt-3 border-t border-line pt-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 text-sm">
          <p className="font-medium break-words">{account.name}</p>
          <p className="text-muted">
            {t(account.error ? 'integrations.needsAttention' : 'integrations.connected')}
            {account.lastMessageAt &&
              ` · ${t('integrations.telegram.lastMessage', {
                when: formatWhen(account.lastMessageAt, i18n.language as Locale),
              })}`}
          </p>
        </div>
        {onDisconnect && (
          <Button
            variant="outline"
            aria-label={t('integrations.telegram.disconnectName', { name: account.name })}
            onClick={onDisconnect}
          >
            {t('integrations.telegram.disconnect')}
          </Button>
        )}
      </div>
      {account.error ? (
        <p role="alert" className="mt-2 flex gap-2 rounded-lg bg-danger/10 p-3 text-sm text-danger">
          <TriangleAlert size={16} aria-hidden className="mt-0.5 shrink-0" />
          {/* Only the owner has the form that mends it. */}
          {t(
            !owner
              ? 'integrations.telegram.accountAskOwner'
              : account.error === 'INVALID_TOKEN'
                ? 'integrations.telegram.accountError'
                : 'integrations.telegram.accountFailed',
          )}
        </p>
      ) : (
        !account.lastMessageAt && <p className="mt-2 text-sm text-muted">{t('integrations.telegram.noMessages')}</p>
      )}
    </li>
  )
}

/** The token lives only in this field and the request body: never in the address, storage or a log. */
function ConnectForm({ again }: { again: boolean }) {
  const { t } = useTranslation()
  const [token, setToken] = useState('')
  const [error, setError] = useState<(typeof errorCodes)[number] | 'generic'>()
  const field = useRef<HTMLInputElement>(null)
  const connect = useMutation(
    trpc.integrations.connectTelegram.mutationOptions({
      // Offline should say so at once rather than wait, holding the token, for the network to return.
      networkMode: 'always',
      // Nothing keeps the token once the request is over.
      gcTime: 0,
    }),
  )

  function fail(code: string) {
    setError(errorCodes.find((known) => known === code) ?? 'generic')
    field.current?.focus()
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (connect.isPending) return
    const parsed = connectTelegramSchema.safeParse({ token })
    if (!parsed.success) return fail('INVALID_TOKEN')
    setError(undefined)
    let id: string
    try {
      id = (await connect.mutateAsync(parsed.data)).id
    } catch (failure) {
      return fail(failure instanceof Error ? failure.message : '')
    }
    connect.reset()
    setToken('')
    await invalidateMessaging()
    const bot = queryClient.getQueryData(trpc.integrations.list.queryKey())?.find((a) => a.id === id)
    if (bot) toast.success(t('integrations.telegram.connectedToast', { name: bot.name }))
  }

  return (
    <div className="mt-4 border-t border-line pt-4">
      {!again && (
        <ol className="mb-4 list-decimal space-y-1 pl-5 text-sm">
          <li>
            <Trans
              i18nKey="integrations.telegram.step1"
              components={{
                botFather: (
                  <a
                    href="https://t.me/BotFather"
                    target="_blank"
                    rel="noreferrer"
                    className="text-accent underline underline-offset-4"
                    title={t('integrations.telegram.newTab')}
                  >
                    @BotFather
                  </a>
                ),
              }}
            />
          </li>
          <li>{t('integrations.telegram.step2')}</li>
          <li>{t('integrations.telegram.step3')}</li>
        </ol>
      )}
      <form noValidate onSubmit={(event) => void submit(event)} className="flex flex-col gap-3">
        <Field
          ref={field}
          type="password"
          // Keeps password managers from putting a saved sign-in password here.
          autoComplete="new-password"
          spellCheck={false}
          label={t(again ? 'integrations.telegram.newToken' : 'integrations.telegram.token')}
          hint={t('integrations.telegram.tokenHint')}
          error={error && t(`integrations.telegram.errors.${error}`)}
          value={token}
          onChange={(event) => {
            setToken(event.target.value)
            setError(undefined)
          }}
        />
        {/* Said aloud even when the focus is already in the field, as after Enter. */}
        <p role="status" className="sr-only">
          {connect.isPending
            ? t('integrations.telegram.connecting')
            : error && t(`integrations.telegram.errors.${error}`)}
        </p>
        <Button type="submit" className="self-start" disabled={connect.isPending}>
          {t(connect.isPending ? 'integrations.telegram.connecting' : 'integrations.telegram.connect')}
        </Button>
        <p className="text-xs text-muted">{t('integrations.telegram.oneCopy')}</p>
      </form>
    </div>
  )
}

function DisconnectDialog({ account, onClose }: { account: Account; onClose: () => void }) {
  const { t } = useTranslation()
  const disconnect = useMutation(
    trpc.integrations.disconnect.mutationOptions({
      networkMode: 'always',
      async onSuccess() {
        await invalidateMessaging()
        toast.success(t('integrations.telegram.disconnected', { name: account.name }))
        onClose()
      },
    }),
  )
  return (
    <FormDialog
      open
      onOpenChange={(open) => !open && onClose()}
      title={t('integrations.telegram.disconnectTitle', { name: account.name })}
      submit={t('integrations.telegram.disconnect')}
      cancel={t('integrations.cancel')}
      close={t('integrations.close')}
      onCancel={onClose}
      onSubmit={() => disconnect.mutate({ id: account.id })}
      busy={disconnect.isPending}
      error={disconnect.isError ? t('integrations.telegram.disconnectFailed') : undefined}
    >
      <p className="text-sm text-muted">{t('integrations.telegram.disconnectBody')}</p>
    </FormDialog>
  )
}
