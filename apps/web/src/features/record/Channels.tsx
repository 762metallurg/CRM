import { type ChannelKind, maxContactChannels } from '@nytka/shared/constants'
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button.tsx'
import { useMounted } from '../../lib/mounted.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { useIsOwner } from '../../lib/role.ts'
import { toasterId } from '../../lib/toaster.ts'
import { trpc } from '../../lib/trpc.ts'
import { type Contact, undoDuration } from './data.ts'
import { InlineText } from './InlineText.tsx'
import { type Channel, isPending, useChannels } from './useChannels.ts'

const kinds = ['phone', 'email', 'telegram'] as const satisfies readonly ChannelKind[]
const inputTypes = { phone: 'tel', email: 'email', telegram: 'text' } as const

export function Channels({ contact }: { contact: Contact }) {
  const { t } = useTranslation()
  const channels = useChannels(contact.id)
  const owner = useIsOwner()
  const mounted = useMounted()
  // The panel's toaster is gone with the panel.
  const failed = () => toast.error(t('record.saveFailed'), { toasterId: mounted.current ? toasterId : undefined })

  const remove = (channel: Channel) =>
    void channels.remove(channel.id).then(
      (removed) =>
        removed &&
        toast(t('record.channelRemoved'), {
          toasterId,
          duration: undoDuration,
          action: { label: t('record.undo'), onClick: () => void channels.restore(channel.id, removed).catch(failed) },
        }),
      failed,
    )

  return kinds.map((kind) => {
    const label = t(`record.channel.${kind}`)

    return (
      <fieldset key={kind} className="min-w-0">
        <legend className="text-xs text-muted">{label}</legend>
        <ul>
          {contact.channels
            .filter((channel) => channel.kind === kind)
            .map((channel) => (
              <li key={channel.id} className="flex items-start gap-1">
                <div className="min-w-0 flex-1">
                  <InlineText
                    label={label}
                    value={channel.value}
                    type={inputTypes[kind]}
                    // It has no id to be changed by until the server answers.
                    disabled={isPending(channel)}
                    // Emptying a value removes it.
                    onSave={(next) => (next ? channels.update(channel.id, next) : channels.remove(channel.id))}
                  >
                    {(draft) => <Duplicates kind={kind} value={draft} contactId={contact.id} />}
                  </InlineText>
                  {!channel.shared && (
                    <p className="flex flex-wrap items-center gap-x-2 text-xs text-warning">
                      {t(owner ? 'record.notShared' : 'record.notSharedMember')}
                      {owner && (
                        <Button
                          variant="link"
                          size="sm"
                          className="px-0"
                          aria-label={t('record.shareValue', { value: channel.value })}
                          onClick={() => void channels.share(channel.id).catch(failed)}
                        >
                          {t('record.share')}
                        </Button>
                      )}
                    </p>
                  )}
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 shrink-0"
                  aria-label={t('record.removeValue', { value: channel.value })}
                  disabled={isPending(channel)}
                  onClick={() => remove(channel)}
                >
                  <X size={14} aria-hidden />
                </Button>
              </li>
            ))}
        </ul>
        {contact.channels.length < maxContactChannels && (
          <InlineText
            key="add"
            label={t(`record.add.${kind}`)}
            value=""
            emptyText={t(`record.add.${kind}`)}
            type={inputTypes[kind]}
            onSave={(next) => (next ? channels.add(kind, next) : Promise.resolve())}
          >
            {(draft) => <Duplicates kind={kind} value={draft} contactId={contact.id} />}
          </InlineText>
        )}
      </fieldset>
    )
  })
}

/** Warns while typing a phone or email that another contact already has. */
function Duplicates({ kind, value, contactId }: { kind: ChannelKind; value: string; contactId: string }) {
  const { t } = useTranslation()
  const openRecord = useOpenRecord()
  const [settled, setSettled] = useState(value)
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), 300)
    return () => clearTimeout(timer)
  }, [value])

  const search = settled.trim()
  const { data } = useQuery({
    ...trpc.contacts.duplicates.queryOptions({ [kind]: search, excludeId: contactId }),
    enabled: kind !== 'telegram' && search.length > 4,
  })
  if (!data?.length) return null
  return (
    <p role="status" className="text-xs">
      {t('record.duplicate')}{' '}
      {data.map((other) => (
        <Button
          key={other.id}
          variant="link"
          size="sm"
          className="px-1"
          onClick={() => void openRecord({ contactId: other.id })}
        >
          {other.name}
        </Button>
      ))}
    </p>
  )
}
