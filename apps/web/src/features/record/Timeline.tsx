import type { TimelineRecord } from '@nytka/shared'
import type { Locale } from '@nytka/shared/constants'
import { type InfiniteData, useInfiniteQuery, useMutation, useQuery } from '@tanstack/react-query'
import {
  ArrowRight,
  CalendarDays,
  Check,
  MessageCircle,
  Pencil,
  Plus,
  RotateCcw,
  StickyNote,
  Trash2,
  Trophy,
  Upload,
  X,
} from 'lucide-react'
import { useEffect, useId, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { formatWhen } from '../../lib/format.ts'
import { optimistic } from '../../lib/optimistic.ts'
import { toasterId } from '../../lib/toaster.ts'
import { trpc } from '../../lib/trpc.ts'
import { formatMeetingWhen, useMeetingTitle } from '../meetings/data.ts'
import { TestBadge } from '../meetings/TestBadge.tsx'
import { type Activity, type TimelinePage, undoDuration } from './data.ts'

const input = (record: TimelineRecord) => ({ record, limit: 20 })
export const timelineKey = (record: TimelineRecord) => trpc.timeline.list.infiniteQueryKey(input(record))
export const timelineOptions = (record: TimelineRecord) =>
  trpc.timeline.list.infiniteQueryOptions(input(record), { getNextPageParam: (page) => page.nextCursor })

const editItems = (data: InfiniteData<TimelinePage>, edit: (items: Activity[]) => Activity[]) => ({
  ...data,
  pages: data.pages.map((page) => ({ ...page, items: edit(page.items) })),
})

const icons = {
  note: StickyNote,
  created: Plus,
  imported: Upload,
  deal_created: Plus,
  stage_changed: ArrowRight,
  deal_won: Trophy,
  deal_lost: X,
  deal_reopened: RotateCcw,
  task_done: Check,
  message: MessageCircle,
  meeting: CalendarDays,
}

/** Newest first, drawn as one continuous thread. */
export function Timeline({ record }: { record: TimelineRecord }) {
  const { t } = useTranslation()
  const headingId = useId()
  const heading = useRef<HTMLHeadingElement>(null)
  const timeline = useInfiniteQuery(timelineOptions(record))
  const me = useQuery(trpc.identity.me.queryOptions()).data
  const key = timelineKey(record)
  // One queue, so that an Undo can never overtake its own delete.
  const scope = { id: 'record-notes' }

  const update = useMutation({
    ...trpc.timeline.updateNote.mutationOptions(
      optimistic<InfiniteData<TimelinePage>, { id: string; body: string }>(key, (data, note) =>
        editItems(data, (items) => items.map((a) => (a.noteId === note.id ? { ...a, noteBody: note.body } : a))),
      ),
    ),
    scope,
  })
  const remove = useMutation({
    ...trpc.timeline.deleteNote.mutationOptions(
      optimistic<InfiniteData<TimelinePage>, { id: string }>(key, (data, note) =>
        editItems(data, (items) => items.filter((a) => a.noteId !== note.id)),
      ),
    ),
    scope,
  })
  const restore = useMutation({
    ...trpc.timeline.restoreNote.mutationOptions(optimistic<unknown, { id: string }>(key, (data) => data)),
    scope,
  })

  async function deleteNote(id: string) {
    // The button that had focus is about to disappear.
    heading.current?.focus()
    try {
      const deleted = remove.mutateAsync({ id })
      toast(t('record.note.deleted'), {
        toasterId,
        id,
        duration: undoDuration,
        action: {
          label: t('record.undo'),
          onClick: () => {
            // Take focus back now: otherwise the toaster pulls it away from whatever is focused next.
            heading.current?.focus()
            void restore.mutateAsync({ id }).catch(() => toast.error(t('record.saveFailed'), { toasterId }))
          },
        },
      })
      await deleted
    } catch {
      toast.error(t('record.note.deleteFailed'), { toasterId, id })
    }
  }

  const items = timeline.data?.pages.flatMap((page) => page.items) ?? []

  return (
    <section aria-labelledby={headingId} className="flex flex-col gap-3">
      {/* On a phone the tab above already says it. */}
      <h3 ref={heading} id={headingId} tabIndex={-1} className="text-sm font-semibold max-md:sr-only">
        {t('record.timeline.title')}
      </h3>
      {timeline.isPending && (
        <p role="status" className="text-sm text-muted">
          {t('app.loading')}
        </p>
      )}
      {timeline.isError && (
        <div role="alert" className="flex items-center gap-2 text-sm">
          {t('record.timeline.failed')}
          <Button variant="outline" size="sm" onClick={() => void timeline.refetch()}>
            {t('app.retry')}
          </Button>
        </div>
      )}
      {timeline.data && items.length === 0 && <p className="text-sm text-muted">{t('record.timeline.empty')}</p>}
      <ol>
        {items.map((item, index) => (
          <Entry
            key={item.id}
            item={item}
            // On a contact's own timeline every entry is about them.
            about={'companyId' in record ? (item.contactName ?? undefined) : undefined}
            onCompany={'companyId' in record}
            onDeal={'dealId' in record}
            own={item.authorId !== null && item.authorId === me?.user.id}
            owner={me?.role === 'owner'}
            continues={index < items.length - 1 || timeline.hasNextPage}
            onSave={(body) => update.mutateAsync({ id: item.noteId as string, body })}
            onDelete={() => void deleteNote(item.noteId as string)}
          />
        ))}
      </ol>
      {timeline.hasNextPage && (
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          disabled={timeline.isFetchingNextPage}
          onClick={() => void timeline.fetchNextPage()}
        >
          {timeline.isFetchingNextPage ? t('app.loading') : t('record.timeline.more')}
        </Button>
      )}
    </section>
  )
}

interface EntryProps {
  item: Activity
  /** The contact an entry on a company timeline is about. */
  about: string | undefined
  onCompany: boolean
  onDeal: boolean
  own: boolean
  /** A workspace owner may delete anyone's note, though not rewrite it. */
  owner: boolean
  continues: boolean
  onSave: (body: string) => Promise<unknown>
  onDelete: () => void
}

function Entry({ item, about, onCompany, onDeal, own, owner, continues, onSave, onDelete }: EntryProps) {
  const { t, i18n } = useTranslation()
  const [draft, setDraft] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const field = useRef<HTMLTextAreaElement>(null)
  const editButton = useRef<HTMLButtonElement>(null)
  const focusNext = useRef<'field' | 'button' | null>(null)
  const Icon = icons[item.type]
  const meetingTitle = useMeetingTitle()
  // A meeting's entry was written when it was copied; what matters is when the meeting is.
  const meeting =
    item.meetingStartsAt && item.meetingEndsAt
      ? { startsAt: item.meetingStartsAt, endsAt: item.meetingEndsAt, allDay: !!item.meetingAllDay }
      : null

  useEffect(() => {
    if (focusNext.current === 'field') field.current?.focus()
    else if (focusNext.current === 'button') editButton.current?.focus()
    else return
    focusNext.current = null
  })

  // Written with the entry, so it reads the same after a stage is renamed.
  const data = item.data as { from?: string; to?: string; title?: string; reason?: string; automation?: string }
  const titles = {
    note: () => t('record.timeline.note'),
    imported: () => t('record.timeline.imported'),
    created: () =>
      !onCompany
        ? t('record.timeline.contactCreated')
        : item.contactId
          ? t('record.timeline.contactAdded')
          : t('record.timeline.companyCreated'),
    deal_created: () => t('record.timeline.dealCreated'),
    stage_changed: () => t('record.timeline.stageChanged', { from: data.from, to: data.to }),
    deal_won: () => t('record.timeline.dealWon'),
    deal_lost: () => t('record.timeline.dealLost'),
    deal_reopened: () => t('record.timeline.dealReopened'),
    task_done: () => t('record.timeline.taskDone', { title: data.title }),
    message: () => t(item.messageDirection === 'out' ? 'record.timeline.messageOut' : 'record.timeline.messageIn'),
    meeting: () =>
      t('record.timeline.meeting', {
        title: meetingTitle({ title: item.meetingTitle ?? '', test: !!item.meetingTest }),
      }),
  }
  const title = titles[item.type]()

  const close = () => {
    focusNext.current = 'button'
    setDraft(null)
    setFailed(false)
  }

  async function save() {
    const body = draft?.trim()
    if (!body) return
    close()
    if (body === item.noteBody) return
    try {
      await onSave(body)
    } catch {
      setDraft((current) => current ?? body)
      setFailed(true)
    }
  }

  return (
    <li
      className={cn(
        'relative flex gap-3 pb-5',
        continues && 'before:absolute before:top-7 before:bottom-0 before:left-[13px] before:w-0.5 before:bg-accent',
      )}
    >
      <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent">
        <Icon size={14} aria-hidden />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="min-w-0 text-sm font-semibold break-words">
            {[
              title,
              onDeal ? null : item.dealTitle,
              about,
              item.type === 'note' && !own && item.actorName,
              data.automation && t('record.timeline.byRule', { name: data.automation }),
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          {(own || owner) && item.noteId && draft === null && (
            <div className="-my-0.5 flex shrink-0">
              {own && (
                <Button
                  ref={editButton}
                  variant="ghost"
                  size="icon"
                  className="size-6"
                  aria-label={t('record.note.edit')}
                  onClick={() => {
                    focusNext.current = 'field'
                    setDraft(item.noteBody)
                  }}
                >
                  <Pencil size={13} aria-hidden />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon"
                className="size-6"
                aria-label={t('record.note.delete')}
                onClick={onDelete}
              >
                <Trash2 size={13} aria-hidden />
              </Button>
            </div>
          )}
          {meeting ? (
            item.meetingTest && (
              <span className="ml-auto">
                <TestBadge />
              </span>
            )
          ) : (
            <time
              dateTime={item.occurredAt}
              title={new Date(item.occurredAt).toLocaleString(i18n.language, { timeZone: 'Europe/Kyiv' })}
              className="ml-auto shrink-0 text-xs text-muted"
            >
              {formatWhen(item.occurredAt, i18n.language as Locale)}
            </time>
          )}
        </div>
        {item.type !== 'note' && item.actorName && <p className="text-sm text-muted">{item.actorName}</p>}
        {meeting && (
          <p className="text-sm text-muted">
            <time dateTime={meeting.startsAt}>{formatMeetingWhen(meeting, i18n.language as Locale)}</time>
          </p>
        )}
        {item.messageKind && (
          <p className="text-sm break-words whitespace-pre-wrap text-muted">
            {item.messageKind !== 'text' && (
              <span className="font-medium">[{t(`record.timeline.attachment.${item.messageKind}`)}] </span>
            )}
            {item.messageBody}
          </p>
        )}
        {data.reason && <p className="text-sm break-words text-muted">{data.reason}</p>}
        {item.noteBody !== null &&
          (draft === null ? (
            <p className="text-sm break-words whitespace-pre-wrap text-muted">{item.noteBody}</p>
          ) : (
            <div data-editing className="mt-1 flex flex-col gap-2">
              <textarea
                ref={field}
                aria-label={t('record.note.edit')}
                rows={3}
                maxLength={10_000}
                value={draft}
                className="field-sizing-content w-full rounded-lg border border-control bg-surface p-2 text-sm"
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Escape') close()
                  else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
                    event.preventDefault()
                    void save()
                  }
                }}
              />
              {failed && (
                <p role="alert" className="text-xs text-danger">
                  {t('record.saveFailed')}
                </p>
              )}
              <div className="flex gap-2">
                <Button size="sm" disabled={!draft.trim()} onClick={() => void save()}>
                  {t('record.save')}
                </Button>
                <Button size="sm" variant="ghost" onClick={close}>
                  {t('record.cancel')}
                </Button>
              </div>
            </div>
          ))}
      </div>
    </li>
  )
}
