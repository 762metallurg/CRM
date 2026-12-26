import { and, eq, gt, inArray, lt, notInArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { CalendarAdapter, CalendarEventData } from '../../integrations/calendar.ts'
import { ProviderError } from '../../integrations/channel.ts'
import type { SyncAccount } from '../../integrations/sync.ts'
import type { Tx } from '../../platform/context.ts'
import type { Db } from '../../platform/db.ts'
import { matchMeetings } from './match.ts'
import { calendarEvent } from './schema.ts'

const day = 86_400_000
/** What a full copy covers, around now. */
export const pastDays = 30
export const futureDays = 180
/**
 * How often to copy everything again: a sync token only reports what changed, so events the window has since
 * moved onto would otherwise never arrive.
 */
const fullEveryMs = day
const maxPages = 50

const cursorSchema = z.object({ token: z.string(), fullAt: z.number() })

function readCursor(cursor: string | null) {
  if (!cursor) return null
  try {
    return cursorSchema.parse(JSON.parse(cursor))
  } catch {
    return null
  }
}

interface Range {
  from: Date
  to: Date
}

/** All pages of one listing. Null when the sync token is no longer accepted. */
async function fetchAll(adapter: CalendarAdapter, account: SyncAccount, query: { syncToken: string } | Range) {
  const events: CalendarEventData[] = []
  let pageToken: string | undefined
  for (let pages = 0; pages < maxPages; pages++) {
    const page = await adapter.list(await account.accessToken(), { ...query, pageToken })
    if (page === 'expired') return null
    events.push(...page.events)
    if (!page.nextPageToken) {
      if (!page.nextSyncToken) throw new ProviderError('UNAVAILABLE')
      return { events, token: page.nextSyncToken }
    }
    pageToken = page.nextPageToken
  }
  throw new ProviderError('UNAVAILABLE')
}

const declined = (event: CalendarEventData) => event.attendees.some((a) => a.self && a.response === 'declined')

/** Writes what a listing said. `full` also removes what a full listing of the window no longer has. */
async function save(tx: Tx, account: SyncAccount, events: CalendarEventData[], range: Range, full: boolean) {
  const { workspaceId, id: accountId } = account
  const ofAccount = and(eq(calendarEvent.workspaceId, workspaceId), eq(calendarEvent.accountId, accountId))
  // The last word on an event wins: one can appear on two pages.
  const latest = new Map(events.map((event) => [event.externalId, event]))
  const removed: string[] = []
  const kept: CalendarEventData[] = []
  const older: CalendarEventData[] = []
  for (const event of latest.values()) {
    // Cancelled, declined by the owner, or moved further ahead than what is copied.
    if (event.cancelled || declined(event) || event.startsAt >= range.to) removed.push(event.externalId)
    else if (event.endsAt <= range.from) older.push(event)
    else kept.push(event)
  }
  // Something from before the window that changed is updated if it was copied, not newly brought in.
  if (older.length) {
    const known = await tx
      .select({ externalId: calendarEvent.externalId })
      .from(calendarEvent)
      .where(
        and(
          ofAccount,
          inArray(
            calendarEvent.externalId,
            older.map((event) => event.externalId),
          ),
        ),
      )
    const ids = new Set(known.map((row) => row.externalId))
    kept.push(...older.filter((event) => ids.has(event.externalId)))
  }

  if (removed.length) await tx.delete(calendarEvent).where(and(ofAccount, inArray(calendarEvent.externalId, removed)))
  for (let start = 0; start < kept.length; start += 500) {
    await tx
      .insert(calendarEvent)
      .values(
        kept.slice(start, start + 500).map(({ cancelled: _, ...event }) => ({ ...event, workspaceId, accountId })),
      )
      .onConflictDoUpdate({
        target: [calendarEvent.accountId, calendarEvent.externalId],
        set: {
          title: sql`excluded.title`,
          location: sql`excluded.location`,
          url: sql`excluded.url`,
          meetingUrl: sql`excluded.meeting_url`,
          startsAt: sql`excluded.starts_at`,
          endsAt: sql`excluded.ends_at`,
          allDay: sql`excluded.all_day`,
          attendees: sql`excluded.attendees`,
          updatedAt: sql`now()`,
        },
      })
  }
  if (full) {
    const seen = kept.map((event) => event.externalId)
    await tx.delete(calendarEvent).where(
      and(
        ofAccount,
        // A day inside the edges: all-day events are stored as UTC days, which Google compares in its own zone.
        gt(calendarEvent.endsAt, new Date(range.from.getTime() + day)),
        lt(calendarEvent.startsAt, new Date(range.to.getTime() - day)),
        seen.length ? notInArray(calendarEvent.externalId, seen) : undefined,
      ),
    )
  }
}

/**
 * Copies changed meetings of the primary calendar and says who they are with. Every meeting in the window is
 * kept, also one with no contact: the task calendar shows the whole day. Gets the cursor it returned last time
 * (null at first) and returns the next one. Safe to run again from the same cursor.
 */
export async function syncCalendar(
  deps: {
    db: Db
    adapter: CalendarAdapter
    /** Locks the account for the transaction. False when it was disconnected or connected again meanwhile. */
    stillConnected(tx: Tx): Promise<boolean>
  },
  account: SyncAccount,
  cursor: string | null,
): Promise<string | null> {
  const now = Date.now()
  const range = { from: new Date(now - pastDays * day), to: new Date(now + futureDays * day) }
  const previous = readCursor(cursor)
  const incremental =
    previous && now - previous.fullAt < fullEveryMs
      ? await fetchAll(deps.adapter, account, { syncToken: previous.token })
      : null
  const listed = incremental ?? (await fetchAll(deps.adapter, account, range))
  // A fresh listing by range has no sync token to expire.
  if (!listed) throw new ProviderError('UNAVAILABLE')

  await deps.db.transaction(async (tx) => {
    if (!(await deps.stillConnected(tx))) throw new ProviderError('UNAVAILABLE')
    await save(tx, account, listed.events, range, !incremental)
    await matchMeetings(tx, account)
  })
  return JSON.stringify({ token: listed.token, fullAt: incremental && previous ? previous.fullAt : now })
}
