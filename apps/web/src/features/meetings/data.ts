import type { Locale } from '@nytka/shared/constants'
import { useQuery } from '@tanstack/react-query'
import type { inferOutput } from '@trpc/tanstack-react-query'
import { useTranslation } from 'react-i18next'
import { addDays, dayOf, timeOf } from '../../lib/due.ts'
import { trpc } from '../../lib/trpc.ts'
import { formatDay } from '../tasks/format.ts'

export type Meeting = inferOutput<typeof trpc.calendar.list>[number]

/** A meeting on one of its days. `time` is null when it fills that day from the start. */
export interface DayMeeting {
  meeting: Meeting
  time: string | null
}

// Meetings arrive from outside at any moment, so a screen that opens asks again.
const fresh = { refetchOnMount: 'always' } as const

export const useMeetings = (from: string, to: string) => useQuery(trpc.calendar.list.queryOptions({ from, to }, fresh))

export const useUpcomingMeetings = (contactId: string) =>
  useQuery(trpc.calendar.upcoming.queryOptions({ contactId }, fresh))

/** The first and last day a meeting is on. An all-day one has dates of its own, the same in every zone. */
export function meetingSpan({ startsAt, endsAt, allDay }: Pick<Meeting, 'startsAt' | 'endsAt' | 'allDay'>) {
  if (allDay) return { first: startsAt.slice(0, 10), last: addDays(endsAt.slice(0, 10), -1) }
  // One that ends at midnight is not on the next day.
  const end = Math.max(Date.parse(startsAt), Date.parse(endsAt) - 1)
  return { first: dayOf(new Date(startsAt)), last: dayOf(new Date(end)) }
}

/** The meetings of each day between two days, those filling the day first, then by the clock. */
export function meetingsByDay(meetings: Meeting[], from: string, to: string) {
  const days = new Map<string, DayMeeting[]>()
  for (const meeting of meetings) {
    const { first, last } = meetingSpan(meeting)
    for (let day = first > from ? first : from; day <= last && day <= to; day = addDays(day, 1)) {
      const time = !meeting.allDay && day === first ? timeOf(meeting.startsAt) : null
      const list = days.get(day) ?? []
      list.push({ meeting, time })
      days.set(day, list)
    }
  }
  for (const list of days.values()) list.sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''))
  return days
}

/** What a meeting is called: a test one and one with no name have words for it. */
export function useMeetingTitle() {
  const { t } = useTranslation()
  return (meeting: { title: string; test: boolean }) =>
    meeting.title || t(meeting.test ? 'meetings.testTitle' : 'meetings.noTitle')
}

/** "26 December, 14:00–15:00", or the days of one that lasts all day. */
export function formatMeetingWhen(meeting: Pick<Meeting, 'startsAt' | 'endsAt' | 'allDay'>, locale: Locale) {
  const { first, last } = meetingSpan(meeting)
  const options = { day: 'numeric', month: 'long', year: 'numeric' } as const
  const date = (day: string) => formatDay(day, locale, options)
  if (meeting.allDay) return first === last ? date(first) : `${date(first)} – ${date(last)}`
  const [start, end] = [timeOf(meeting.startsAt), timeOf(meeting.endsAt)]
  return first === last ? `${date(first)}, ${start}–${end}` : `${date(first)}, ${start} – ${date(last)}, ${end}`
}
