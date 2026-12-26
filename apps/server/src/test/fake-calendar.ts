// The part of the Calendar API that Nytka calls, over the events a test puts in the calendar.
import { randomUUID } from 'node:crypto'

/** An event resource as Google gives it, e.g. `{ id, status, summary, start: { dateTime }, end, attendees }`. */
export type FakeEvent = Record<string, unknown> & { id: string }

export interface FakeCalendar {
  events: FakeEvent[]
  /** Smaller than asked for, so that a test can have several pages. */
  calendarPageSize?: number
}

/** What each sync token had seen: the events as they were, by id. */
const tokens = new WeakMap<FakeCalendar, Map<string, Map<string, string>>>()
const tokensOf = (calendar: FakeCalendar) => {
  let found = tokens.get(calendar)
  if (!found) {
    found = new Map()
    tokens.set(calendar, found)
  }
  return found
}

/** As Google does now and then: every token handed out so far is answered with 410. */
export const expireSyncTokens = (calendar: FakeCalendar) => tokensOf(calendar).clear()

const instant = (value: unknown) => {
  const { date, dateTime } = (value ?? {}) as { date?: string; dateTime?: string }
  return Date.parse(dateTime ?? `${date}T00:00:00Z`)
}

export function fakeCalendar(calendar: FakeCalendar, method: string, path: string, url: URL) {
  if (method !== 'GET' || path !== '/calendars/primary/events') return null
  const asked = url.searchParams
  const syncToken = asked.get('syncToken')
  const from = asked.get('timeMin')
  const to = asked.get('timeMax')
  if (asked.get('singleEvents') !== 'true' || (syncToken && (from || to))) return { status: 400 as const }

  let items: FakeEvent[]
  if (syncToken) {
    const seen = tokensOf(calendar).get(syncToken)
    if (!seen) return { status: 410 as const }
    const ids = new Set(calendar.events.map((event) => event.id))
    items = [
      ...calendar.events.filter((event) => seen.get(event.id) !== JSON.stringify(event)),
      // A deleted event is reported with little more than its id.
      ...[...seen.keys()].filter((id) => !ids.has(id)).map((id) => ({ id, status: 'cancelled' })),
    ]
  } else {
    items = calendar.events.filter(
      (event) =>
        event.status !== 'cancelled' &&
        (!from || instant(event.end) > Date.parse(from)) &&
        (!to || instant(event.start) < Date.parse(to)),
    )
  }

  const size = Math.min(Number(asked.get('maxResults') ?? 250), calendar.calendarPageSize ?? 2500)
  const start = Number(asked.get('pageToken') ?? 0)
  const page = items.slice(start, start + size)
  if (start + size < items.length) return { items: page, nextPageToken: String(start + size) }
  const nextSyncToken = randomUUID()
  tokensOf(calendar).set(nextSyncToken, new Map(calendar.events.map((event) => [event.id, JSON.stringify(event)])))
  return { items: page, nextSyncToken }
}
