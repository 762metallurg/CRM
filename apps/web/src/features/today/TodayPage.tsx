import { type Locale, maxPageSize } from '@nytka/shared/constants'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi } from '@tanstack/react-router'
import { Plus } from 'lucide-react'
import { type FocusEvent, type ReactNode, type RefObject, useId, useLayoutEffect, useRef } from 'react'
import { useTranslation } from 'react-i18next'
import { LoadError } from '../../components/LoadError.tsx'
import { useListKeys } from '../../components/list-keys.ts'
import { EmptyState, PageTitle } from '../../components/Page.tsx'
import { Button } from '../../components/ui/button.tsx'
import { cn } from '../../lib/cn.ts'
import { addDays, dayOf, isOverdue, timeZone } from '../../lib/due.ts'
import { useIsOwner } from '../../lib/role.ts'
import { useDocumentTitle } from '../../lib/title.ts'
import { trpc } from '../../lib/trpc.ts'
import { openCreate } from '../command/store.ts'
import { ImportButton } from '../import/ImportButton.tsx'
import { meetingsByDay, useMeetings } from '../meetings/data.ts'
import { MeetingList } from '../meetings/MeetingList.tsx'
import { setSearchOpen } from '../search/store.ts'
import { type Task, useTaskActions } from '../tasks/data.ts'
import { Segmented } from '../tasks/Segmented.tsx'
import { leaveRow, TaskRow } from '../tasks/TaskRow.tsx'
import { Unanswered } from './Unanswered.tsx'
import { Unplanned } from './Unplanned.tsx'
import { useTaskEditor } from './useTaskEditor.tsx'

const route = getRouteApi('/_app/')

/** What needs doing now: late and today's tasks, today's meetings, unanswered messages, and open deals nobody has planned. */
export function TodayPage() {
  const { t, i18n } = useTranslation()
  const locale = i18n.language as Locale
  useDocumentTitle(t('nav.today'))
  const navigate = route.useNavigate()
  const who = route.useSearch().who ?? 'mine'
  const me = useQuery(trpc.identity.me.queryOptions()).data?.user.id
  const mine = who === 'mine' ? me : undefined
  const enabled = who === 'all' || !!me
  const today = dayOf()

  const late = useQuery(
    trpc.tasks.list.queryOptions(
      { state: 'open', assigneeId: mine, to: addDays(today, -1), limit: maxPageSize },
      { enabled },
    ),
  )
  const due = useQuery(
    trpc.tasks.list.queryOptions(
      { state: 'open', assigneeId: mine, from: today, to: today, limit: maxPageSize },
      { enabled },
    ),
  )
  const unplanned = useQuery(
    trpc.deals.list.queryOptions(
      { noNextStep: true, sort: 'idle', ownerIds: mine ? [mine] : undefined, limit: maxPageSize },
      { enabled },
    ),
  )
  // Chats belong to nobody, so both views show them all.
  const accounts = useQuery(trpc.integrations.list.queryOptions())
  const messages = useQuery(trpc.conversations.list.queryOptions({ filter: 'unanswered', limit: maxPageSize }))
  // Meetings come from the workspace's one calendar, so both views show them all.
  const calendar = useMeetings(today, today)
  const queries = [late, due, unplanned, accounts, messages, calendar]

  const container = useRef<HTMLDivElement>(null)
  const actions = useTaskActions()
  const editor = useTaskEditor()
  const keepFocus = useKeepFocus(container)
  useListKeys((step) => {
    const rows = rowsOf(container.current)
    const current = rowIndex(rows, document.activeElement)
    rows[Math.max(0, Math.min(rows.length - 1, current + step))]?.focus()
  })
  const toggle = (task: Task) => {
    leaveRow(container.current, task.id)
    actions.toggle(task)
  }

  // A time earlier today is late as well.
  const open = [...(late.data?.items ?? []), ...(due.data?.items ?? [])].filter((task) => !task.doneAt)
  const overdue = open.filter((task) => isOverdue(task))
  const todays = open.filter((task) => !isOverdue(task))
  const deals = unplanned.data?.items ?? []
  const unanswered = messages.data?.items ?? []
  const inbox = !!accounts.data?.length
  const meetings = (meetingsByDay(calendar.data ?? [], today, today).get(today) ?? []).map((entry) => entry.meeting)
  // Messages and meetings make a second column beside the tasks.
  const aside = inbox || meetings.length > 0
  const loading = queries.some((query) => query.isPending)
  const failed = queries.some((query) => query.isError && !query.data)
  const nothing =
    !loading && !failed && overdue.length + todays.length + deals.length + unanswered.length + meetings.length === 0

  const date = new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', timeZone }).format(
    new Date(),
  )

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <div className="mr-auto">
          <PageTitle>{t('nav.today')}</PageTitle>
          <p className="text-sm text-muted first-letter:uppercase">{date}</p>
        </div>
        <Segmented
          label={t('agenda.who.label')}
          value={who}
          options={[
            { value: 'mine', label: t('agenda.who.mine') },
            { value: 'all', label: t('agenda.who.all') },
          ]}
          onChange={(value) => void navigate({ search: { who: value === 'all' ? value : undefined }, replace: true })}
        />
        <div className="hidden gap-3 sm:flex">
          <Button variant="outline" onClick={() => openCreate('task')}>
            <Plus size={16} aria-hidden />
            {t('agenda.addTask')}
          </Button>
          <Button onClick={() => openCreate('deal')}>
            <Plus size={16} aria-hidden />
            {t('agenda.addDeal')}
          </Button>
        </div>
        <Button
          size="icon"
          className="size-10 sm:hidden"
          aria-label={t('command.createTitle')}
          onClick={() => setSearchOpen(true, 'create')}
        >
          <Plus size={18} aria-hidden />
        </Button>
      </div>

      {/* biome-ignore lint/a11y/noStaticElementInteractions: it only notes where the focus is. */}
      <div ref={container} tabIndex={-1} onFocus={keepFocus} className="mt-4 flex flex-col gap-4 outline-none">
        {failed ? (
          <LoadError
            message={t('agenda.loadFailed')}
            retry={t('agenda.retry')}
            onRetry={() => {
              for (const query of queries) void query.refetch()
            }}
          />
        ) : loading ? (
          <Skeleton />
        ) : nothing ? (
          <Nothing />
        ) : (
          <>
            {/* The day's tasks are one column, messages and meetings another; on a phone they follow. */}
            <div className={cn('grid items-start gap-4', (aside || overdue.length > 0) && 'lg:grid-cols-2')}>
              <div className={cn('min-w-0', aside ? 'flex flex-col gap-4' : 'contents')}>
                {overdue.length > 0 && (
                  <Section
                    title={t('agenda.overdue')}
                    count={overdue.length}
                    partial={!!late.data?.nextCursor}
                    tone="bg-danger/10 text-danger"
                  >
                    {(labelledBy) => (
                      <Tasks tasks={overdue} onEdit={editor.edit} labelledBy={labelledBy} onToggle={toggle} />
                    )}
                  </Section>
                )}
                <Section title={t('agenda.today')} count={todays.length} partial={!!due.data?.nextCursor}>
                  {(labelledBy) =>
                    todays.length > 0 ? (
                      <Tasks tasks={todays} onEdit={editor.edit} labelledBy={labelledBy} onToggle={toggle} hideToday />
                    ) : (
                      <p className="py-3 text-sm text-muted">{t('agenda.noneToday')}</p>
                    )
                  }
                </Section>
              </div>
              {aside && (
                <div className="flex min-w-0 flex-col gap-4">
                  {inbox && (
                    <Section
                      title={t('agenda.unanswered')}
                      count={unanswered.length}
                      partial={!!messages.data?.nextCursor}
                      tone={unanswered.length > 0 ? 'bg-warning-soft text-warning' : undefined}
                    >
                      {(labelledBy) =>
                        unanswered.length > 0 ? (
                          <Unanswered chats={unanswered} labelledBy={labelledBy} />
                        ) : (
                          <p className="py-3 text-sm text-muted">{t('agenda.noUnanswered')}</p>
                        )
                      }
                    </Section>
                  )}
                  {meetings.length > 0 && (
                    <Section title={t('meetings.today')} count={meetings.length} partial={false}>
                      {(labelledBy) => <MeetingList meetings={meetings} labelledBy={labelledBy} />}
                    </Section>
                  )}
                </div>
              )}
            </div>
            {deals.length > 0 && (
              <Section
                title={t('agenda.unplanned')}
                count={deals.length}
                partial={!!unplanned.data?.nextCursor}
                tone="bg-warning-soft text-warning"
              >
                {(labelledBy) => (
                  <Unplanned
                    deals={deals}
                    labelledBy={labelledBy}
                    onPlan={(dealId) => editor.add({ link: { dealId }, day: today })}
                  />
                )}
              </Section>
            )}
          </>
        )}
      </div>
      {editor.dialog}
    </>
  )
}

const rowsOf = (container: HTMLElement | null) => [
  ...(container?.querySelectorAll<HTMLElement>('[data-row-open]') ?? []),
]
const rowIndex = (rows: HTMLElement[], inside: Element | null) =>
  rows.findIndex((row) => row.closest('li')?.contains(inside))

/**
 * A planned deal or a changed task leaves the screen, maybe with the focus on it: carry on from the row that
 * took its place. Returns the handler that notes where the focus is.
 */
function useKeepFocus(container: RefObject<HTMLDivElement | null>) {
  const last = useRef<{ element: HTMLElement; index: number }>(null)
  useLayoutEffect(() => {
    const focused = last.current
    if (!focused || focused.element.isConnected) return
    last.current = null
    if (document.activeElement !== document.body) return
    const rows = rowsOf(container.current)
    const next = rows[Math.min(focused.index, rows.length - 1)] ?? container.current
    next?.focus()
  })
  return (event: FocusEvent<HTMLElement>) => {
    last.current = { element: event.target, index: Math.max(0, rowIndex(rowsOf(container.current), event.target)) }
  }
}

function Tasks(props: {
  tasks: Task[]
  labelledBy: string
  onToggle: (task: Task) => void
  onEdit: (task: Task) => void
  hideToday?: boolean
}) {
  return (
    <ul aria-labelledby={props.labelledBy}>
      {props.tasks.map((task) => (
        <TaskRow
          key={task.id}
          task={task}
          hideToday={props.hideToday}
          className="border-t border-line first:border-t-0"
          onToggle={props.onToggle}
          onEdit={props.onEdit}
        />
      ))}
    </ul>
  )
}

function Section(props: {
  title: string
  count: number
  /** Only part of the list is loaded, so the count is a lower bound. */
  partial: boolean
  tone?: string
  children: (headingId: string) => ReactNode
}) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="min-w-0 rounded-xl border border-line bg-surface px-3 pt-3 pb-1 sm:px-4">
      <h2 id={id} className="flex items-center gap-2 font-semibold">
        {props.title}
        <span className={cn('rounded-full px-2 text-xs leading-5 font-medium', props.tone ?? 'bg-accent-soft')}>
          {props.count}
          {props.partial && '+'}
        </span>
      </h2>
      {props.children(id)}
    </section>
  )
}

function Skeleton() {
  const { t } = useTranslation()
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <p role="status" className="sr-only">
        {t('agenda.loading')}
      </p>
      {[0, 1].map((card) => (
        <div key={card} aria-hidden className="rounded-xl border border-line bg-surface p-4 motion-safe:animate-pulse">
          <div className="h-4 w-32 rounded bg-line" />
          {[0, 1, 2].map((row) => (
            <div key={row} className="flex items-center gap-3 pt-4">
              <div className="size-6 rounded-full bg-line" />
              <div className="h-3.5 w-1/2 rounded bg-line" />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

/** Nothing to do. A workspace with no contacts yet is told where to begin. */
function Nothing() {
  const { t } = useTranslation()
  const owner = useIsOwner()
  const contacts = useQuery(trpc.contacts.count.queryOptions({}))
  if (contacts.isPending) return <Skeleton />
  const fresh = contacts.data === 0
  return (
    <EmptyState
      title={t(fresh ? 'agenda.startTitle' : 'agenda.clearTitle')}
      body={t(fresh ? 'agenda.startBody' : 'agenda.clearBody')}
    >
      {fresh && owner && <ImportButton />}
      <Button variant={fresh ? 'primary' : 'outline'} onClick={() => openCreate('contact')}>
        <Plus size={16} aria-hidden />
        {t('agenda.addContact')}
      </Button>
      <Button variant="outline" onClick={() => openCreate('deal')}>
        <Plus size={16} aria-hidden />
        {t('agenda.addDeal')}
      </Button>
    </EmptyState>
  )
}
