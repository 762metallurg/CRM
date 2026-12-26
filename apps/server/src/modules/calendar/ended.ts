import { timeZone } from '@nytka/shared'
import { sql } from 'drizzle-orm'
import { calendarEvent } from './schema.ts'

/**
 * A meeting that is still ahead or going on. An all-day one is stored as whole UTC days, the last one excluded, so
 * it is over when that date comes in the workspace's zone, not at UTC midnight.
 */
export function notEnded(now = new Date()) {
  const at = sql`${now.toISOString()}::timestamptz`
  return sql`case when ${calendarEvent.allDay}
    then (${calendarEvent.endsAt} at time zone 'UTC')::date > (${at} at time zone ${timeZone})::date
    else ${calendarEvent.endsAt} > ${at} end`
}
