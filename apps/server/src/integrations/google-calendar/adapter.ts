// Calendar API: https://developers.google.com/workspace/calendar/api/v3/reference/events/list
// Sync rules: https://developers.google.com/workspace/calendar/api/guides/sync
import { z } from 'zod'
import type { GoogleConfig } from '../../platform/config.ts'
import type { CalendarAdapter, CalendarAttendee, CalendarEventData } from '../calendar.ts'
import { GoogleError, googleRequest } from '../google/http.ts'

const maxTitle = 500
const maxAttendees = 100
/** Entries of a calendar that are not meetings with anyone. */
const notMeetings = new Set(['birthday', 'focusTime', 'outOfOffice', 'workingLocation'])

const person = z.object({
  email: z.string().optional(),
  displayName: z.string().optional(),
  self: z.boolean().optional(),
})
const moment = z.object({ date: z.iso.date().optional(), dateTime: z.string().optional() })

// Everything but the id is optional: a cancelled event may carry nothing else.
const event = z.object({
  id: z.string(),
  status: z.string().optional(),
  eventType: z.string().optional(),
  summary: z.string().optional(),
  location: z.string().optional(),
  htmlLink: z.string().optional(),
  hangoutLink: z.string().optional(),
  conferenceData: z
    .object({
      entryPoints: z.array(z.object({ entryPointType: z.string().optional(), uri: z.string().optional() })).optional(),
    })
    .optional(),
  start: moment.optional(),
  end: moment.optional(),
  organizer: person.optional(),
  attendees: z
    .array(person.extend({ resource: z.boolean().optional(), responseStatus: z.string().optional() }))
    .optional(),
})

const page = z.object({
  items: z.array(event).default([]),
  nextPageToken: z.string().optional(),
  nextSyncToken: z.string().optional(),
})

const httpsUrl = (value: string | undefined) =>
  value && URL.canParse(value) && new URL(value).protocol === 'https:' ? value : null

const instant = (value: z.infer<typeof moment> | undefined) => {
  const date = new Date(value?.dateTime ?? (value?.date ? `${value.date}T00:00:00Z` : ''))
  return Number.isNaN(date.getTime()) ? null : date
}

const responses = ['needsAction', 'declined', 'tentative', 'accepted'] as const

function attendeesOf({ attendees = [], organizer }: z.infer<typeof event>): CalendarAttendee[] {
  const found = new Map<string, CalendarAttendee>()
  const add = (from: z.infer<typeof person>, response: string | undefined) => {
    const email = from.email?.trim().toLowerCase()
    if (!email || found.has(email)) return
    found.set(email, {
      email,
      name: from.displayName?.slice(0, maxTitle) ?? null,
      self: from.self ?? false,
      response: responses.find((known) => known === response) ?? 'needsAction',
    })
  }
  // A room is not a person.
  for (const one of attendees) if (!one.resource) add(one, one.responseStatus)
  // Whoever set the meeting up is part of it, listed or not.
  if (organizer && !organizer.self) add(organizer, 'accepted')
  return [...found.values()].slice(0, maxAttendees)
}

function toEvent(item: z.infer<typeof event>): CalendarEventData {
  const startsAt = instant(item.start)
  const endsAt = instant(item.end)
  const video = item.conferenceData?.entryPoints?.find((entry) => entry.entryPointType === 'video')?.uri
  return {
    externalId: item.id,
    cancelled: item.status === 'cancelled' || notMeetings.has(item.eventType ?? '') || !startsAt || !endsAt,
    title: (item.summary ?? '').trim().slice(0, maxTitle),
    location: item.location?.trim().slice(0, maxTitle) || null,
    url: httpsUrl(item.htmlLink),
    meetingUrl: httpsUrl(video) ?? httpsUrl(item.hangoutLink),
    startsAt: startsAt ?? new Date(0),
    endsAt: endsAt ?? new Date(0),
    allDay: !!item.start?.date,
    attendees: attendeesOf(item),
  }
}

export function googleCalendarAdapter(config: GoogleConfig): CalendarAdapter {
  return {
    async list(token, query) {
      try {
        const answer = await googleRequest(`${config.urls.calendar}/calendars/primary/events`, {
          token,
          schema: page,
          query: {
            // Each occurrence of a repeating event on its own. The same on every request, as sync tokens require.
            singleEvents: true,
            maxResults: 500,
            pageToken: query.pageToken,
            // A sync token may not be combined with a time range.
            ...('syncToken' in query
              ? { syncToken: query.syncToken }
              : { timeMin: query.from.toISOString(), timeMax: query.to.toISOString() }),
          },
        })
        return {
          events: answer.items.map(toEvent),
          nextPageToken: answer.nextPageToken ?? null,
          nextSyncToken: answer.nextSyncToken ?? null,
        }
      } catch (error) {
        if (error instanceof GoogleError && error.status === 410) return 'expired'
        throw error
      }
    },
  }
}
