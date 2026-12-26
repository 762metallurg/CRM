import type { Locale } from '@nytka/shared/constants'
import { useMutation, useQuery } from '@tanstack/react-query'
import { CalendarCheck, CalendarClock, Plus } from 'lucide-react'
import { lazy, Suspense, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button.tsx'
import { invalidateRecords } from '../../lib/invalidate.ts'
import { formatMoney } from '../../lib/money.ts'
import { useOpenRecord } from '../../lib/record.ts'
import { useIsOwner } from '../../lib/role.ts'
import { trpc } from '../../lib/trpc.ts'
import { ContactPicker } from '../deals/ContactPicker.tsx'
import { NextStep } from '../deals/NextStep.tsx'
import { formatMeetingWhen, useMeetingTitle, useUpcomingMeetings } from '../meetings/data.ts'
import { isSooner } from '../meetings/span.ts'
import type { Task } from '../tasks/data.ts'
import { DueLabel } from '../tasks/TaskRow.tsx'
import { Avatar } from './Avatar.tsx'
import type { Conversation } from './data.ts'

const MeetingDialog = lazy(() => import('../meetings/MeetingDialog.tsx'))

export interface ContextActions {
  onTask: () => void
  onDeal: () => void
  onEditTask: (task: Task) => void
  onCreateContact: () => void
}

/** Who the chat is with: the linked contact and what is open with them, or a way to say who it is. */
export function Context({
  chat,
  actions,
  withButtons,
}: {
  chat: Conversation
  actions: ContextActions
  /** Where the header has no room for "Task" and "Deal". */
  withButtons?: boolean
}) {
  const { t } = useTranslation()
  const top = useRef<HTMLDivElement>(null)

  const owner = useIsOwner()
  // Unlinking a mail thread leaves it to the owner alone, so a member is not offered it.
  const mayUnlink = owner || chat.provider !== 'google'
  const link = useMutation(trpc.conversations.link.mutationOptions())
  const unlink = useMutation(trpc.conversations.unlink.mutationOptions())
  const failed = () => void toast.error(t('inbox.context.failed'))

  // The button pressed goes away with the change, so focus moves to the top of the column first.
  async function linkTo(contact: { id: string; name: string }) {
    top.current?.focus()
    try {
      await link.mutateAsync({ conversationId: chat.id, contactId: contact.id })
      await invalidateRecords()
      toast.success(t('inbox.context.linked', { name: contact.name }), {
        action: mayUnlink
          ? {
              label: t('inbox.context.undo'),
              onClick: () => void unlink.mutateAsync({ id: chat.id }).then(invalidateRecords, failed),
            }
          : undefined,
      })
    } catch {
      failed()
    }
  }

  async function removeLink(contactId: string) {
    top.current?.focus()
    try {
      await unlink.mutateAsync({ id: chat.id })
      await invalidateRecords()
      toast(t('inbox.context.unlinked'), {
        action: {
          label: t('inbox.context.undo'),
          onClick: () => void link.mutateAsync({ conversationId: chat.id, contactId }).then(invalidateRecords, failed),
        },
      })
    } catch {
      failed()
    }
  }

  return (
    <div ref={top} tabIndex={-1} className="flex flex-col gap-4 outline-none">
      {chat.contactId ? (
        <Linked
          contactId={chat.contactId}
          actions={actions}
          withButtons={withButtons}
          onUnlink={mayUnlink ? () => void removeLink(chat.contactId as string) : undefined}
        />
      ) : (
        <Unknown chat={chat} onCreate={actions.onCreateContact} onLink={(contact) => void linkTo(contact)} />
      )}
    </div>
  )
}

function Linked({
  contactId,
  actions,
  withButtons,
  onUnlink,
}: {
  contactId: string
  actions: ContextActions
  withButtons?: boolean
  onUnlink?: () => void
}) {
  const { t, i18n } = useTranslation()
  const id = useId()
  const openRecord = useOpenRecord()
  const contact = useQuery(trpc.contacts.get.queryOptions({ id: contactId }))
  const tasks = useQuery(trpc.tasks.list.queryOptions({ contactId, limit: 50 }))
  const deals = useQuery(trpc.deals.list.queryOptions({ contactId, status: 'open', limit: 20 }))
  const meetings = useUpcomingMeetings(contactId)
  const meetingTitle = useMeetingTitle()
  const [openMeeting, setOpenMeeting] = useState(false)
  // The soonest first, as the server orders them.
  const task = tasks.data?.items.find((one) => !one.doneAt)
  const meeting = meetings.data?.[0]
  // A meeting is the next step when it comes before the task, or there is none.
  const meetingFirst = !!meeting && (!task || isSooner(meeting, task))
  const next = meetingFirst ? undefined : task

  if (!contact.data)
    return contact.isError ? (
      <div role="alert" className="flex flex-col items-start gap-2 text-sm">
        {t('inbox.context.loadFailed')}
        <Button variant="outline" size="sm" onClick={() => void contact.refetch()}>
          {t('inbox.retry')}
        </Button>
      </div>
    ) : (
      <div className="h-32 rounded-lg bg-line motion-safe:animate-pulse" />
    )
  const { name, companyName, channels } = contact.data

  return (
    <>
      <div className="flex flex-col items-center gap-1 border-b border-line pb-4 text-center">
        <Avatar name={name} />
        <button
          type="button"
          aria-label={t('inbox.context.open', { name })}
          className="min-h-6 max-w-full font-semibold break-words hover:underline"
          onClick={() => void openRecord({ contactId })}
        >
          {name}
        </button>
        {companyName && <p className="text-xs text-muted">{companyName}</p>}
      </div>

      {withButtons && (
        <div className="grid grid-cols-2 gap-2">
          <Button variant="outline" onClick={actions.onTask}>
            <Plus size={16} aria-hidden />
            {t('inbox.context.task')}
          </Button>
          <Button variant="outline" onClick={actions.onDeal}>
            <Plus size={16} aria-hidden />
            {t('inbox.context.deal')}
          </Button>
        </div>
      )}

      {channels.length > 0 && (
        <dl className="flex flex-col gap-3 border-b border-line pb-4 text-sm">
          {channels.map((channel) => (
            <div key={channel.id}>
              <dt className="text-xs text-muted">{t(`inbox.context.${channel.kind}`)}</dt>
              <dd className="break-words">
                {channel.kind === 'telegram' ? (
                  channel.value
                ) : (
                  <a
                    className="hover:underline"
                    href={`${channel.kind === 'email' ? 'mailto' : 'tel'}:${channel.value}`}
                  >
                    {channel.value}
                  </a>
                )}
              </dd>
            </div>
          ))}
        </dl>
      )}

      <section aria-labelledby={`${id}-next`} className="flex flex-col gap-2">
        <h3 id={`${id}-next`} className="text-sm font-semibold">
          {t('inbox.context.nextStep')}
        </h3>
        {meetingFirst ? (
          <button
            type="button"
            className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3 text-left text-sm hover:bg-accent-soft"
            onClick={() => setOpenMeeting(true)}
          >
            <CalendarClock size={16} aria-hidden className="shrink-0 text-muted" />
            <span className="min-w-0 flex-1 break-words">
              <span className="sr-only">{t('meetings.meeting')}: </span>
              {meetingTitle(meeting)}
            </span>
            <span className="text-xs text-muted">{formatMeetingWhen(meeting, i18n.language as Locale)}</span>
          </button>
        ) : next ? (
          <button
            type="button"
            className="flex flex-wrap items-center gap-2 rounded-lg border border-line p-3 text-left text-sm hover:bg-accent-soft"
            onClick={() => actions.onEditTask(next)}
          >
            <CalendarCheck size={16} aria-hidden className="shrink-0 text-muted" />
            <span className="min-w-0 flex-1 break-words">{next.title}</span>
            <DueLabel task={next} />
          </button>
        ) : (
          tasks.data && meetings.data && <p className="text-sm text-muted">{t('inbox.context.noNextStep')}</p>
        )}
      </section>
      {openMeeting && meeting && (
        <Suspense fallback={null}>
          <MeetingDialog meeting={meeting} onClose={() => setOpenMeeting(false)} />
        </Suspense>
      )}

      <section aria-labelledby={`${id}-deals`} className="flex flex-col gap-2">
        <h3 id={`${id}-deals`} className="text-sm font-semibold">
          {t('inbox.context.deals')}
        </h3>
        {deals.data?.items.length === 0 && <p className="text-sm text-muted">{t('inbox.context.noDeals')}</p>}
        <ul className="flex flex-col gap-2 empty:hidden">
          {deals.data?.items.map((deal) => (
            <li key={deal.id} className="rounded-lg border border-line p-3">
              <button
                type="button"
                className="min-h-6 max-w-full text-left text-sm font-semibold break-words hover:underline"
                onClick={() => void openRecord({ dealId: deal.id })}
              >
                {deal.title}
              </button>
              <p className="flex flex-wrap justify-between gap-x-2 text-xs text-muted">
                <span>{deal.companyName}</span>
                <span className="font-semibold text-ink tabular-nums">
                  {formatMoney(deal.amount, deal.currency, i18n.language as Locale)}
                </span>
              </p>
              <NextStep deal={deal} className="mt-1" />
            </li>
          ))}
        </ul>
      </section>

      {onUnlink && (
        <Button variant="link" size="sm" className="self-start px-0" onClick={onUnlink}>
          {t('inbox.context.unlink')}
        </Button>
      )}
    </>
  )
}

function Unknown({
  chat,
  onCreate,
  onLink,
}: {
  chat: Conversation
  onCreate: () => void
  onLink: (contact: { id: string; name: string }) => void
}) {
  const { t } = useTranslation()
  const id = useId()
  const [searching, setSearching] = useState(false)
  const similar = useQuery(trpc.contacts.list.queryOptions({ q: chat.name.slice(0, 200), limit: 3 })).data?.items
  const who = chat.username ? `@${chat.username}` : chat.name

  return (
    <>
      <div className="flex flex-col gap-2">
        <h3 className="font-semibold">{t('inbox.context.unknownTitle')}</h3>
        <p className="text-sm break-words text-muted">{t('inbox.context.unknownBody', { name: who })}</p>
        <Button onClick={onCreate}>{t('inbox.context.create')}</Button>
        <Button variant="outline" aria-expanded={searching} onClick={() => setSearching((value) => !value)}>
          {t('inbox.context.linkExisting')}
        </Button>
        {searching && <ContactPicker label={t('inbox.context.search')} exclude={[]} onPick={onLink} />}
      </div>
      {!!similar?.length && (
        <section aria-labelledby={id} className="border-t border-line pt-3">
          <h3 id={id} className="text-xs text-muted">
            {t('inbox.context.similar')}
          </h3>
          <ul className="mt-2 flex flex-col gap-2">
            {similar.map((contact) => (
              <li key={contact.id} className="flex items-center gap-2">
                <Avatar name={contact.name} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm">{contact.name}</span>
                  <span className="block truncate text-xs text-muted">{contact.companyName}</span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={t('inbox.context.linkTo', { name: contact.name })}
                  onClick={() => onLink(contact)}
                >
                  {t('inbox.context.link')}
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
