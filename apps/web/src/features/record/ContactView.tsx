import { normalizeText } from '@nytka/shared/text'
import { useMutation, usePrefetchInfiniteQuery, useQuery } from '@tanstack/react-query'
import { ArrowUpRight } from 'lucide-react'
import { useId, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button.tsx'
import { useMounted } from '../../lib/mounted.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { queryClient, trpc } from '../../lib/trpc.ts'
import { Channels } from './Channels.tsx'
import { Composer } from './Composer.tsx'
import { type Contact, isNotFound, type Member, optimistic, retryUnlessNotFound, toasterId } from './data.ts'
import { Frame, Unavailable } from './Frame.tsx'
import { Fact, OwnerField, Section } from './fields.tsx'
import { InlineText } from './InlineText.tsx'
import { Timeline, timelineOptions } from './Timeline.tsx'
import { useDeleteRecord } from './useDelete.ts'

export function ContactView({ id, onClose }: { id: string; onClose: () => void }) {
  const { t } = useTranslation()
  const record = { contactId: id }
  const query = useQuery({ ...trpc.contacts.get.queryOptions({ id }), retry: retryUnlessNotFound })
  const members = useQuery(trpc.identity.members.queryOptions()).data ?? []
  // Asked for together with the record, so the panel loads in one request.
  usePrefetchInfiniteQuery(timelineOptions(record))
  const deleteRecord = useDeleteRecord(record, onClose)
  const mounted = useMounted()

  const key = trpc.contacts.get.queryKey({ id })
  // Changes to one contact go to the server in the order they were made.
  const scope = { id: `contact-${id}` }
  const update = useMutation({
    ...trpc.contacts.update.mutationOptions(
      optimistic<Contact, { name?: string; channels?: Contact['channels']; companyId?: string | null }>(
        key,
        (contact, { name, channels }) => ({
          ...contact,
          name: name ?? contact.name,
          channels: channels ?? contact.channels,
        }),
      ),
    ),
    scope,
  })
  const assign = useMutation({
    ...trpc.contacts.update.mutationOptions(
      optimistic<Contact, { ownerId?: string | null }>(key, (contact, { ownerId = null }) => ({
        ...contact,
        ownerId,
        ownerName: members.find((m) => m.id === ownerId)?.name ?? null,
      })),
    ),
    scope,
  })

  // A record deleted elsewhere must not linger from the cache.
  if (!query.data || isNotFound(query.error))
    return <Unavailable error={query.error} onRetry={() => void query.refetch()} />
  const contact = query.data

  const changeOwner = (owner: Member | null) =>
    void assign
      .mutateAsync({ id, ownerId: owner?.id ?? null })
      // The panel's toaster is gone with the panel.
      .catch(() => toast.error(t('record.saveFailed'), { toasterId: mounted.current ? toasterId : undefined }))

  return (
    <Frame
      name={contact.name}
      subtitle={[contact.companyName, contact.ownerName && t('record.ownedBy', { name: contact.ownerName })]}
      deleteLabel={t('record.deleteContact')}
      onDelete={() => void deleteRecord()}
      fields={
        <Section title={t('record.fields')}>
          <Fact label={t('record.contactName')}>
            <InlineText
              label={t('record.contactName')}
              value={contact.name}
              required
              onSave={(name) => update.mutateAsync({ id, name })}
            />
          </Fact>
          <Channels contact={contact} save={(channels) => update.mutateAsync({ id, channels })} />
          <CompanyField contact={contact} />
          <OwnerField
            ownerId={contact.ownerId}
            ownerName={contact.ownerName}
            members={members}
            onChange={changeOwner}
          />
        </Section>
      }
      activity={
        <>
          <Composer record={record} />
          <Timeline record={record} />
        </>
      }
    />
  )
}

/** Typing a new name creates the company; an existing one is reused. */
function CompanyField({ contact }: { contact: Contact }) {
  const { t } = useTranslation()
  const listId = useId()
  const openRecord = useOpenRecord()
  const [typed, setTyped] = useState('')
  const suggestions = useQuery({
    ...trpc.companies.list.queryOptions({ q: typed.trim(), limit: 20 }),
    enabled: typed.trim().length > 0,
  }).data?.items
  const create = useMutation(trpc.companies.create.mutationOptions())
  const update = useMutation(trpc.contacts.update.mutationOptions())

  const save = useMutation({
    mutationFn: async (name: string) => {
      let companyId: string | null = null
      if (name) {
        const { items } = await queryClient.fetchQuery({
          ...trpc.companies.list.queryOptions({ q: name, limit: 200 }),
          staleTime: 0,
        })
        const existing = items.find((company) => normalizeText(company.name) === normalizeText(name))
        companyId = existing?.id ?? (await create.mutateAsync({ name })).id
      }
      await update.mutateAsync({ id: contact.id, companyId })
    },
    ...optimistic<Contact, string>(trpc.contacts.get.queryKey({ id: contact.id }), (data, name) => ({
      ...data,
      // The link appears once the server says which company this is.
      companyId: null,
      companyName: name || null,
    })),
    scope: { id: `contact-${contact.id}` },
  })

  return (
    <Fact label={t('record.company')}>
      <div className="flex items-start gap-1">
        <div className="min-w-0 flex-1">
          <InlineText
            label={t('record.company')}
            value={contact.companyName ?? ''}
            list={listId}
            onDraft={setTyped}
            onSave={(name) => save.mutateAsync(name)}
          />
        </div>
        {contact.companyId && (
          <Button
            variant="ghost"
            size="icon"
            className="size-8 shrink-0"
            aria-label={t('record.openCompany', { name: contact.companyName })}
            title={t('record.openCompany', { name: contact.companyName })}
            onClick={() => void openRecord({ companyId: contact.companyId as string })}
          >
            <ArrowUpRight size={16} aria-hidden />
          </Button>
        )}
      </div>
      <datalist id={listId}>
        {suggestions?.map((company) => (
          <option key={company.id} value={company.name} />
        ))}
      </datalist>
    </Fact>
  )
}
