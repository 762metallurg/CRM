import { useInfiniteQuery, useMutation, usePrefetchInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button.tsx'
import { useMounted } from '../../lib/mounted.ts'
import { optimistic } from '../../lib/optimistic.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { toasterId } from '../../lib/toaster.ts'
import { trpc } from '../../lib/trpc.ts'
import { RecordDeals } from '../deals/RecordDeals.tsx'
import { RecordTasks } from '../tasks/RecordTasks.tsx'
import { Composer } from './Composer.tsx'
import { type Company, isNotFound, type Member, retryUnlessNotFound } from './data.ts'
import { Frame, Unavailable } from './Frame.tsx'
import { Fact, OwnerField, Section } from './fields.tsx'
import { InlineText } from './InlineText.tsx'
import { Timeline, timelineOptions } from './Timeline.tsx'
import { useDeleteRecord } from './useDelete.ts'

type Changes = { name?: string; domain?: string | null; phone?: string | null; ownerId?: string | null }

export function CompanyView({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, i18n } = useTranslation()
  const record = { companyId: id }
  const query = useQuery({ ...trpc.companies.get.queryOptions({ id }), retry: retryUnlessNotFound })
  const members = useQuery(trpc.identity.members.queryOptions()).data ?? []
  const contactPages = useInfiniteQuery(
    trpc.contacts.list.infiniteQueryOptions({ companyId: id }, { getNextPageParam: (page) => page.nextCursor }),
  )
  const contacts = contactPages.data?.pages.flatMap((page) => page.items)
  usePrefetchInfiniteQuery(timelineOptions(record))
  const openRecord = useOpenRecord()
  const deleteRecord = useDeleteRecord(record, onClose)
  const mounted = useMounted()

  const update = useMutation({
    ...trpc.companies.update.mutationOptions(
      optimistic<Company, Changes>(trpc.companies.get.queryKey({ id }), (company, changes) => ({
        ...company,
        name: changes.name ?? company.name,
        domain: changes.domain === undefined ? company.domain : changes.domain,
        phone: changes.phone === undefined ? company.phone : changes.phone,
        ownerId: changes.ownerId === undefined ? company.ownerId : changes.ownerId,
        ownerName:
          changes.ownerId === undefined
            ? company.ownerName
            : (members.find((m) => m.id === changes.ownerId)?.name ?? null),
      })),
    ),
    scope: { id: `company-${id}` },
  })

  // A record deleted elsewhere must not linger from the cache.
  if (!query.data || isNotFound(query.error))
    return <Unavailable error={query.error} onRetry={() => void query.refetch()} />
  const company = query.data
  const save = (changes: Changes) => update.mutateAsync({ id, ...changes })

  const changeOwner = (owner: Member | null) =>
    void save({ ownerId: owner?.id ?? null }).catch(() =>
      // The panel's toaster is gone with the panel.
      toast.error(t('record.saveFailed'), { toasterId: mounted.current ? toasterId : undefined }),
    )

  return (
    <Frame
      name={company.name}
      subtitle={[company.domain, company.ownerName && t('record.ownedBy', { name: company.ownerName })]}
      deleteLabel={t('record.deleteCompany')}
      onDelete={() => void deleteRecord()}
      fields={
        <>
          <Section title={t('record.fields')}>
            <Fact label={t('record.companyName')}>
              <InlineText
                label={t('record.companyName')}
                value={company.name}
                required
                onSave={(name) => save({ name })}
              />
            </Fact>
            <Fact label={t('record.domain')}>
              <InlineText
                label={t('record.domain')}
                value={company.domain ?? ''}
                onSave={(domain) => save({ domain: domain || null })}
              />
            </Fact>
            <Fact label={t('record.phone')}>
              <InlineText
                label={t('record.phone')}
                type="tel"
                value={company.phone ?? ''}
                onSave={(phone) => save({ phone: phone || null })}
              />
            </Fact>
            <OwnerField
              ownerId={company.ownerId}
              ownerName={company.ownerName}
              members={members}
              onChange={changeOwner}
            />
          </Section>
          <div className="border-t border-line" />
          <Section title={t('record.related')}>
            <Fact label={`${t('record.contacts')} (${company.contactCount.toLocaleString(i18n.language)})`}>
              {contacts?.length === 0 && <p className="text-sm text-muted">{t('record.noContacts')}</p>}
              <ul className="flex flex-wrap gap-x-3">
                {contacts?.map((contact) => (
                  <li key={contact.id} className="min-w-0">
                    <Button
                      variant="link"
                      size="sm"
                      className="justify-start px-0 text-left break-all"
                      onClick={() => void openRecord({ contactId: contact.id })}
                    >
                      {contact.name}
                    </Button>
                  </li>
                ))}
              </ul>
              {contactPages.hasNextPage && (
                <Button
                  variant="outline"
                  size="sm"
                  disabled={contactPages.isFetchingNextPage}
                  onClick={() => void contactPages.fetchNextPage()}
                >
                  {contactPages.isFetchingNextPage ? t('app.loading') : t('record.moreContacts')}
                </Button>
              )}
            </Fact>
          </Section>
        </>
      }
      activity={
        <>
          <RecordTasks record={record} />
          <RecordDeals record={record} />
          <Composer record={record} />
          <Timeline record={record} />
        </>
      }
    />
  )
}
