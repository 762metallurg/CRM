// What Nytka needs from a calendar: reading only. Provider types stay inside their own folder.

export interface CalendarAttendee {
  /** Lower case. */
  email: string
  name: string | null
  /** The owner of the calendar. */
  self: boolean
  response: 'needsAction' | 'declined' | 'tentative' | 'accepted'
}

export interface CalendarEventData {
  externalId: string
  /** Removed or cancelled. Only the id can be relied on then. */
  cancelled: boolean
  title: string
  location: string | null
  /** The event in the provider's own calendar, and the video call: `https` links or null. */
  url: string | null
  meetingUrl: string | null
  /** For an all-day event, midnight UTC of its first day and of the day after its last. */
  startsAt: Date
  endsAt: Date
  allDay: boolean
  attendees: CalendarAttendee[]
}

export interface CalendarPage {
  events: CalendarEventData[]
  nextPageToken: string | null
  /** On the last page: what to pass as `syncToken` to hear only of changes from here on. */
  nextSyncToken: string | null
}

export interface CalendarAdapter {
  /**
   * Events of the primary calendar, repeating ones as separate meetings. `expired` means the sync token is
   * no longer accepted: forget what was copied and start again with a range.
   */
  list(
    token: string,
    query: ({ syncToken: string } | { from: Date; to: Date }) & { pageToken?: string },
  ): Promise<CalendarPage | 'expired'>
}
