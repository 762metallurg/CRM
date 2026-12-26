// Which days and times a meeting takes up, as the workspace's clock shows them.
import { addDays, dayOf, timeOf } from '../../lib/due.ts'

interface Span {
  startsAt: string
  endsAt: string
  allDay: boolean
}

/** The first and last day a meeting is on. An all-day one has dates of its own, the same in every zone. */
export function meetingSpan({ startsAt, endsAt, allDay }: Span) {
  if (allDay) return { first: startsAt.slice(0, 10), last: addDays(endsAt.slice(0, 10), -1) }
  // One that ends at midnight is not on the next day.
  const end = Math.max(Date.parse(startsAt), Date.parse(endsAt) - 1)
  return { first: dayOf(new Date(startsAt)), last: dayOf(new Date(end)) }
}

/** What to say about a meeting's time in a list of one day's meetings. */
export function timeToday(meeting: Span, today: string) {
  if (meeting.allDay) return { key: 'allDay' as const }
  const { first, last } = meetingSpan(meeting)
  if (first >= today) return { key: 'range' as const, from: timeOf(meeting.startsAt), to: timeOf(meeting.endsAt) }
  // One that began on an earlier day has no start to show for today, and fills it unless it ends before midnight.
  return last === today && dayOf(new Date(meeting.endsAt)) === today
    ? { key: 'until' as const, to: timeOf(meeting.endsAt) }
    : { key: 'allDay' as const }
}

/** Whether a meeting comes before a task is due: by day, then by the clock, a date-only one first. */
export function isSooner(meeting: Span, task: { dueOn: string | null; dueAt: string | null }) {
  const day = task.dueAt ? dayOf(new Date(task.dueAt)) : task.dueOn
  if (!day) return true
  const { first } = meetingSpan(meeting)
  if (first !== day) return first < day
  if (meeting.allDay) return true
  return !!task.dueAt && Date.parse(meeting.startsAt) < Date.parse(task.dueAt)
}
