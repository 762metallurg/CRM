import type { ChannelKind } from '@nytka/shared/constants'
import { useQuery } from '@tanstack/react-query'
import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button.tsx'
import { useMounted } from '../../lib/mounted.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { queryClient, trpc } from '../../lib/trpc.ts'
import { type Contact, toasterId, undoDuration } from './data.ts'
import { InlineText } from './InlineText.tsx'

type Channel = Contact['channels'][number]

const kinds = ['phone', 'email', 'telegram'] as const satisfies readonly ChannelKind[]
const inputTypes = { phone: 'tel', email: 'email', telegram: 'text' } as const
const maxChannels = 20

export function Channels({ contact, save }: { contact: Contact; save: (channels: Channel[]) => Promise<unknown> }) {
  const { t } = useTranslation()
  const mounted = useMounted()
  // The panel's toaster is gone with the panel.
  const failed = () => toast.error(t('record.saveFailed'), { toasterId: mounted.current ? toasterId : undefined })

  return kinds.map((kind) => {
    const values = contact.channels.filter((c) => c.kind === kind).map((c) => c.value)
    const others = contact.channels.filter((c) => c.kind !== kind)
    const saveKind = (next: string[]) => save([...others, ...next.filter(Boolean).map((value) => ({ kind, value }))])
    const label = t(`record.channel.${kind}`)

    // Reads the list again: it may have changed since the removal. Saving replaces the whole list,
    // so without the current one there is nothing safe to add to.
    const putBack = async (channel: Channel, index: number) => {
      const { channels: current } = await queryClient.fetchQuery({
        ...trpc.contacts.get.queryOptions({ id: contact.id }),
        staleTime: 0,
        retry: false,
      })
      const same = current.filter((c) => c.kind === kind)
      await save([...current.filter((c) => c.kind !== kind), ...same.toSpliced(index, 0, channel)])
    }

    const remove = (index: number) => {
      const removed = { kind, value: values[index] as string }
      void saveKind(values.toSpliced(index, 1)).then(
        () =>
          toast(t('record.channelRemoved'), {
            toasterId,
            duration: undoDuration,
            action: { label: t('record.undo'), onClick: () => void putBack(removed, index).catch(failed) },
          }),
        failed,
      )
    }

    return (
      <fieldset key={kind} className="min-w-0">
        <legend className="text-xs text-muted">{label}</legend>
        <ul>
          {values.map((value, index) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: an editor belongs to its position, also while the value changes.
            <li key={index} className="flex items-start gap-1">
              <div className="min-w-0 flex-1">
                <InlineText
                  label={label}
                  value={value}
                  type={inputTypes[kind]}
                  onSave={(next) => saveKind(values.toSpliced(index, 1, next))}
                >
                  {(draft) => <Duplicates kind={kind} value={draft} contactId={contact.id} />}
                </InlineText>
              </div>
              <Button
                variant="ghost"
                size="icon"
                className="size-8 shrink-0"
                aria-label={t('record.removeValue', { value })}
                onClick={() => remove(index)}
              >
                <X size={14} aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
        {contact.channels.length < maxChannels && (
          <InlineText
            key="add"
            label={t(`record.add.${kind}`)}
            value=""
            emptyText={t(`record.add.${kind}`)}
            type={inputTypes[kind]}
            onSave={(next) => saveKind([...values, next])}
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
