import { useMutation, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { FlaskConical, Send } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button.tsx'
import { trpc } from '../../lib/trpc.ts'
import { Card } from './Card.tsx'
import { type Account, invalidateMessaging } from './data.ts'

const pick = <T,>(from: readonly T[]) => from[Math.floor(Math.random() * from.length)] as T

/** Made-up incoming messages. Anyone may send one; only the owner switches the simulator on and off. */
export function SimulatorCard({ account, owner }: { account?: Account; owner: boolean }) {
  const { t } = useTranslation()
  const id = useId()
  // Held here so the switch moves with the click: the mutation reports that it is pending only a moment later.
  const [wanted, setWanted] = useState<boolean>()
  const toggle = {
    networkMode: 'always',
    onSuccess: invalidateMessaging,
    onError: failedToSwitch,
    onSettled: () => setWanted(undefined),
  } as const
  const enable = useMutation(trpc.integrations.enableSimulator.mutationOptions(toggle))
  const disable = useMutation(trpc.integrations.disconnect.mutationOptions(toggle))
  const on = wanted ?? !!account

  function failedToSwitch() {
    toast.error(t('integrations.simulator.switchFailed'))
  }

  return (
    <Card
      title={t('integrations.simulator.title')}
      badge={
        <span className="flex items-center gap-1.5 rounded-full bg-warning-soft px-2.5 py-0.5 text-xs font-medium text-warning">
          <FlaskConical size={14} aria-hidden />
          {t('integrations.simulator.badge')}
        </span>
      }
    >
      <p className="mt-1 text-sm text-muted">{t('integrations.simulator.about')}</p>
      <div className="mt-4 flex items-center justify-between gap-4">
        <div>
          <label htmlFor={id} className="block text-sm font-medium">
            {t('integrations.simulator.switch')}
          </label>
          <p id={`${id}-hint`} className="text-xs text-muted">
            {t('integrations.simulator.switchHint')}
          </p>
        </div>
        <input
          id={id}
          type="checkbox"
          role="switch"
          aria-describedby={`${id}-hint`}
          checked={on}
          aria-checked={on}
          disabled={!owner}
          // Not disabled while switching, which would drop the focus.
          onChange={() => {
            if (wanted !== undefined) return
            setWanted(!account)
            if (account) disable.mutate({ id: account.id })
            else enable.mutate()
          }}
          className="relative h-6 w-10 shrink-0 cursor-pointer appearance-none rounded-full bg-control before:absolute before:top-0.5 before:left-0.5 before:size-5 before:rounded-full before:bg-surface checked:bg-accent checked:before:translate-x-4 disabled:cursor-default disabled:opacity-60 motion-safe:before:transition-transform"
        />
      </div>
      {account && <TestMessages />}
    </Card>
  )
}

function TestMessages() {
  const { t } = useTranslation()
  const chats = useQuery(trpc.conversations.list.queryOptions({}, { refetchOnMount: 'always' })).data?.items
  // The most recent test chat that can still be answered.
  const chat = chats?.find((c) => c.provider === 'simulator' && c.connected)
  const simulate = useMutation(
    trpc.conversations.simulate.mutationOptions({
      networkMode: 'always',
      async onSuccess(_, input) {
        await invalidateMessaging()
        const name = input.sender?.name ?? chat?.name ?? ''
        toast.success(t('integrations.simulator.sent', { name }))
      },
      onError: () => toast.error(t('integrations.simulator.sendFailed')),
    }),
  )

  function fromSomeoneNew() {
    const names = t('integrations.simulator.names', { returnObjects: true })
    const unused = names.filter((name) => !chats?.some((c) => c.name === name))
    simulate.mutate({
      sender: { name: pick(unused.length ? unused : names) },
      text: pick(t('integrations.simulator.openers', { returnObjects: true })),
    })
  }

  return (
    <div className="mt-4 border-t border-line pt-4">
      <div className="flex flex-wrap gap-2">
        <Button disabled={simulate.isPending} onClick={fromSomeoneNew}>
          <Send size={16} aria-hidden />
          {t('integrations.simulator.send')}
        </Button>
        {chat && (
          <Button
            variant="outline"
            // A long name wraps rather than widening a phone.
            className="min-w-0 py-2 break-words"
            disabled={simulate.isPending}
            onClick={() =>
              simulate.mutate({
                conversationId: chat.id,
                text: pick(t('integrations.simulator.followUps', { returnObjects: true })),
              })
            }
          >
            {t('integrations.simulator.reply', { name: chat.name })}
          </Button>
        )}
      </div>
      <Link to="/inbox" className="mt-3 flex min-h-8 w-fit items-center text-sm text-accent hover:underline">
        {t('integrations.openInbox')}
      </Link>
    </div>
  )
}
