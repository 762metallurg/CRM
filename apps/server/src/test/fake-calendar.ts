// The part of the Calendar API that Nytka calls, over the events a test puts in the calendar.

/** An event resource as Google gives it, e.g. `{ id, status, summary, start: { dateTime }, end, attendees }`. */
export type FakeEvent = Record<string, unknown> & { id: string }

export function fakeCalendar(events: FakeEvent[], method: string, path: string, url: URL) {
  if (method !== 'GET' || path !== '/calendars/primary/events') return null
  // A test makes a sync token expire by sending this one.
  if (url.searchParams.get('syncToken') === 'expired') return { status: 410 as const }
  return { items: events, nextSyncToken: 'fake-sync-token' }
}
