import {
  type Announcements,
  DndContext,
  type DragEndEvent,
  DragOverlay,
  PointerSensor,
  pointerWithin,
  useSensor,
  useSensors,
} from '@dnd-kit/core'
import { type Locale, maxPageSize } from '@nytka/shared/constants'
import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { useTranslation } from 'react-i18next'
import { LoadError } from '../../../components/LoadError.tsx'
import { useListKeys } from '../../../components/list-keys.ts'
import { Button } from '../../../components/ui/button.tsx'
import { cn } from '../../../lib/cn.ts'
import { addDays, dayOf, timeOf } from '../../../lib/due.ts'
import { useSingleKeys } from '../../../lib/shortcuts.ts'
import { trpc } from '../../../lib/trpc.ts'
import { type Meeting, meetingsByDay, useMeetings } from '../../meetings/data.ts'
import MeetingDialog from '../../meetings/MeetingDialog.tsx'
import { type Task, type TaskPreset, useTaskActions } from '../data.ts'
import { formatDay } from '../format.ts'
import { Segmented } from '../Segmented.tsx'
import type { TaskState } from '../TaskList.tsx'
import { type CalendarActions, CalendarProvider } from './context.ts'
import { DayDialog, PickDayDialog } from './Dialogs.tsx'
import { addMonths, monthDays, weekDays } from './dates.ts'
import { ItemFace, look } from './Item.tsx'
import { MonthGrid } from './MonthGrid.tsx'
import { PhoneMonth } from './PhoneMonth.tsx'
import { WeekGrid } from './WeekGrid.tsx'

const phone = window.matchMedia('(max-width: 767px)')
const usePhone = () =>
  useSyncExternalStore(
    (changed) => {
      phone.addEventListener('change', changed)
      return () => phone.removeEventListener('change', changed)
    },
    () => phone.matches,
  )

interface Props {
  /** The selected day; its month or week is the one shown. */
  day: string
  span: 'month' | 'week'
  state: TaskState
  assigneeId: string | undefined
  ready: boolean
  onDay: (day: string) => void
  onSpan: (span: 'month' | 'week') => void
  onEdit: (task: Task) => void
  onAdd: (preset: TaskPreset) => void
}

/** Untimed tasks first, then by the clock. */
function groupByDay(tasks: Task[]) {
  const days = new Map<string, Task[]>()
  const sorted = [...tasks].sort((a, b) => (a.dueAt ?? '').localeCompare(b.dueAt ?? '') || a.id.localeCompare(b.id))
  for (const task of sorted) {
    if (!task.dueOn) continue
    const list = days.get(task.dueOn)
    if (list) list.push(task)
    else days.set(task.dueOn, [task])
  }
  return days
}

export default function Calendar(props: Props) {
  const { day, state, assigneeId, onDay } = props
  const { t, i18n } = useTranslation()
  const locale = i18n.language as Locale
  const isPhone = usePhone()
  // A phone has room for the month of dots only.
  const span = isPhone ? 'month' : props.span
  const days = useMemo(() => (span === 'week' ? weekDays(day) : monthDays(day)), [span, day])
  const today = dayOf()

  const query = useInfiniteQuery(
    trpc.tasks.list.infiniteQueryOptions(
      { state, assigneeId, from: days[0], to: days.at(-1), limit: maxPageSize },
      { getNextPageParam: (page) => page.nextCursor, placeholderData: keepPreviousData, enabled: props.ready },
    ),
  )
  const { hasNextPage, isFetching, isFetchNextPageError, fetchNextPage } = query
  // A calendar must not leave days empty because they were on a later page.
  useEffect(() => {
    if (hasNextPage && !isFetching && !isFetchNextPageError) void fetchNextPage()
  }, [hasNextPage, isFetching, isFetchNextPageError, fetchNextPage])
  const byDay = useMemo(
    () =>
      groupByDay(
        (query.data?.pages.flatMap((page) => page.items) ?? []).filter(
          (task) => state === 'all' || (state === 'done') === (task.doneAt !== null),
        ),
      ),
    [query.data, state],
  )

  // Meetings are neither open nor completed tasks, so only a list of the completed leaves them out.
  const from = days[0] as string
  const to = days.at(-1) as string
  const meetings = useMeetings(from, to)
  const meetingDays = useMemo(
    () => meetingsByDay(state === 'done' ? [] : (meetings.data ?? []), from, to),
    [meetings.data, state, from, to],
  )
  const [meeting, setMeeting] = useState<Meeting>()

  const actions = useTaskActions()
  const container = useRef<HTMLDivElement>(null)
  const [openDay, setOpenDay] = useState<string>()
  const [picking, setPicking] = useState<Task>()
  const [dragged, setDragged] = useState<Task>()

  /**
   * A moved task is drawn again in another place: the focus follows it there once it appears. The waiting also
   * lets a closing menu or dialog return the focus first.
   */
  function follow(id: string, to: string, attempts = 20) {
    setTimeout(() => {
      const element =
        container.current?.querySelector<HTMLElement>(`[data-date="${to}"] [data-task="${id}"] button`) ??
        container.current?.querySelector<HTMLElement>(`[data-more="${to}"]`)
      if (element) element.focus()
      else if (attempts) follow(id, to, attempts - 1)
    }, 30)
  }

  /** A task that leaves the screen takes the focus with it: put it on the task's day, after any menu closes. */
  const leave = (task: Task) =>
    setTimeout(() => container.current?.querySelector<HTMLElement>(`[data-day-button="${task.dueOn}"]`)?.focus(), 30)

  const singleKeys = useSingleKeys()
  const calendar: CalendarActions = {
    today,
    shortcuts: singleKeys,
    edit: props.onEdit,
    add: props.onAdd,
    openDay: setOpenDay,
    openMeeting: setMeeting,
    pickDay: setPicking,
    toggle(task) {
      if (state !== 'all') leave(task)
      actions.toggle(task)
    },
    remove(task) {
      leave(task)
      actions.remove(task)
    },
    move(task, to) {
      if (to === task.dueOn) return
      const moved = actions.move(task, to)
      // Out of the dialog's day, the task is no longer in it.
      if (openDay) return
      if (days.includes(to)) {
        if (isPhone) onDay(to)
        follow(task.id, to)
        return
      }
      // Another month is asked for only once the server has the move, or its answer could miss the task.
      void moved.then((done) => {
        if (!done) return
        onDay(to)
        follow(task.id, to)
      })
    },
  }

  useListKeys((step) => {
    const items = [...(container.current?.querySelectorAll<HTMLElement>('[data-row-open]') ?? [])]
    const current = items.indexOf(document.activeElement as HTMLElement)
    items[Math.max(0, Math.min(items.length - 1, current + step))]?.focus()
  })

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  function onDragEnd({ active, over }: DragEndEvent) {
    setDragged(undefined)
    const task = active.data.current?.task as Task | undefined
    const target = over?.data.current as { day: string; hour?: number | null } | undefined
    if (!task || !target) return
    // A month cell keeps the time; a week's hour sets it, keeping the minutes; its top row removes it.
    const time =
      typeof target.hour === 'number'
        ? `${String(target.hour).padStart(2, '0')}:${task.dueAt ? timeOf(task.dueAt).slice(3) : '00'}`
        : target.hour
    actions.move(task, target.day, time)
  }

  const nameOf = (data: unknown) => (data as { task?: Task } | undefined)?.task?.title ?? ''
  const dateOf = (data: unknown) => {
    const target = data as { day?: string } | undefined
    return target?.day ? formatDay(target.day, locale, { day: 'numeric', month: 'long' }) : ''
  }
  const announcements: Announcements = {
    onDragStart: ({ active }) => t('tasks.drag.start', { title: nameOf(active.data.current) }),
    onDragOver: ({ over }) => (over ? t('tasks.drag.over', { date: dateOf(over.data.current) }) : undefined),
    // What happened is said by the message with Undo.
    onDragEnd: () => undefined,
    onDragCancel: () => t('tasks.drag.cancel'),
  }

  const month = formatDay(day, locale, { month: 'long' })
  const title =
    span === 'week'
      ? new Intl.DateTimeFormat(locale, {
          day: 'numeric',
          month: 'long',
          year: 'numeric',
          timeZone: 'UTC',
        }).formatRange(new Date(`${days[0]}T00:00:00Z`), new Date(`${days[6]}T00:00:00Z`))
      : `${month.charAt(0).toLocaleUpperCase(locale)}${month.slice(1)} ${day.slice(0, 4)}`
  const step = (direction: 1 | -1) => onDay(span === 'week' ? addDays(day, 7 * direction) : addMonths(day, direction))
  const nav = 'size-10 border border-control bg-surface'

  return (
    <CalendarProvider value={calendar}>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          size="icon"
          className={nav}
          aria-label={t(span === 'week' ? 'tasks.calendar.previousWeek' : 'tasks.calendar.previousMonth')}
          onClick={() => step(-1)}
        >
          <ChevronLeft size={18} aria-hidden />
        </Button>
        <Button variant="outline" onClick={() => onDay(today)}>
          {t('tasks.calendar.today')}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className={nav}
          aria-label={t(span === 'week' ? 'tasks.calendar.followingWeek' : 'tasks.calendar.nextMonth')}
          onClick={() => step(1)}
        >
          <ChevronRight size={18} aria-hidden />
        </Button>
        <h2 aria-live="polite" className="mr-auto text-lg font-semibold">
          {title}
        </h2>
        <Segmented
          className="max-md:hidden"
          label={t('tasks.calendar.span')}
          value={span}
          options={[
            { value: 'month', label: t('tasks.calendar.month') },
            { value: 'week', label: t('tasks.calendar.week') },
          ]}
          onChange={props.onSpan}
        />
      </div>

      {query.isError && !query.data ? (
        <LoadError message={t('tasks.loadFailed')} retry={t('tasks.retry')} onRetry={() => void query.refetch()} />
      ) : (
        <div ref={container} aria-busy={query.isPending || query.isPlaceholderData} className="mt-3">
          {query.isPending && (
            <p role="status" className="sr-only">
              {t('tasks.loading')}
            </p>
          )}
          {query.isError && (
            <div role="alert" className="mb-2 flex flex-wrap items-center gap-3 text-sm">
              {t('tasks.loadFailed')}
              <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
                {t('tasks.retry')}
              </Button>
            </div>
          )}
          {meetings.isError && (
            <div role="alert" className="mb-2 flex flex-wrap items-center gap-3 text-sm">
              {t('meetings.loadFailed')}
              <Button variant="outline" size="sm" onClick={() => void meetings.refetch()}>
                {t('meetings.retry')}
              </Button>
            </div>
          )}
          <DndContext
            sensors={sensors}
            collisionDetection={pointerWithin}
            accessibility={{ announcements, screenReaderInstructions: { draggable: t('tasks.drag.instructions') } }}
            onDragStart={({ active }) => setDragged(active.data.current?.task as Task)}
            onDragCancel={() => setDragged(undefined)}
            onDragEnd={onDragEnd}
          >
            {isPhone ? (
              <PhoneMonth days={days} selected={day} byDay={byDay} meetings={meetingDays} onSelect={onDay} />
            ) : span === 'week' ? (
              <WeekGrid days={days} byDay={byDay} meetings={meetingDays} />
            ) : (
              <MonthGrid days={days} month={day.slice(0, 7)} byDay={byDay} meetings={meetingDays} />
            )}
            <DragOverlay dropAnimation={null}>
              {dragged && (
                <div
                  className={cn(
                    'flex min-h-6 cursor-grabbing items-center gap-1.5 rounded-md border px-1.5 text-xs shadow-lg',
                    look(dragged).tone,
                    'bg-surface',
                  )}
                >
                  <ItemFace task={dragged} />
                </div>
              )}
            </DragOverlay>
          </DndContext>
          {!isPhone && <p className="mt-2 text-xs text-muted">{t('tasks.calendar.hint')}</p>}
        </div>
      )}
      {openDay && (
        <DayDialog
          day={openDay}
          tasks={byDay.get(openDay) ?? []}
          meetings={meetingDays.get(openDay) ?? []}
          onClose={() => setOpenDay(undefined)}
        />
      )}
      {meeting && (
        <MeetingDialog
          meeting={meeting}
          onClose={() => setMeeting(undefined)}
          onOpenContact={() => setOpenDay(undefined)}
        />
      )}
      {picking && (
        <PickDayDialog
          task={picking}
          onClose={() => setPicking(undefined)}
          onPick={(to) => {
            setPicking(undefined)
            calendar.move(picking, to)
          }}
        />
      )}
    </CalendarProvider>
  )
}
