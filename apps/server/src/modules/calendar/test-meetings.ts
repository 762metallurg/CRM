// Made-up meetings for trying the app without a Google account, kept under the simulator's account. They have
// no title: the screen names them as test meetings in the reader's language.
import { and, eq } from 'drizzle-orm'
import type { ServiceContext } from '../../platform/context.ts'
import { listEmailAddresses } from '../contacts/index.ts'
import { matchMeetings } from './match.ts'
import { calendarEvent, testPrefix } from './schema.ts'

const hour = 3_600_000
/** Days from today, the hour in UTC (late morning or afternoon in Kyiv) and which contact it is with. */
const plan = [
  { days: -2, at: 9, contact: 0 },
  { days: 0, at: 8, contact: 1 },
  { days: 0, at: 13, contact: 2 },
  { days: 1, at: 11, contact: 0 },
  { days: 3, at: 10, contact: null },
  { days: 7, at: 12, contact: 1 },
]
/** The calendar day it is in Kyiv, which the app shows. */
const kyivDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Kyiv' })

/** Replaces the account's test meetings with fresh ones around today. */
export async function addTestMeetings(ctx: ServiceContext, accountId: string) {
  const { db, workspaceId } = ctx
  await db.transaction(async (tx) => {
    await tx
      .delete(calendarEvent)
      .where(and(eq(calendarEvent.workspaceId, workspaceId), eq(calendarEvent.accountId, accountId)))
    const addresses = await listEmailAddresses(tx, workspaceId)
    const people = [...new Map(addresses.map((row) => [row.contactId, row.address])).values()]
    const today = Date.parse(`${kyivDay.format()}T00:00:00Z`)
    await tx.insert(calendarEvent).values(
      plan.map(({ days, at, contact }, index) => {
        const startsAt = new Date(today + days * 24 * hour + at * hour)
        const email = contact === null ? undefined : people[contact % people.length]
        return {
          workspaceId,
          accountId,
          externalId: `${testPrefix}${index}`,
          title: '',
          startsAt,
          endsAt: new Date(startsAt.getTime() + hour),
          attendees: email ? [{ email, name: null, self: false, response: 'accepted' as const }] : [],
        }
      }),
    )
    await matchMeetings(tx, { id: accountId, workspaceId, email: '' })
  })
}

export async function removeTestMeetings(ctx: ServiceContext, accountId: string) {
  await ctx.db
    .delete(calendarEvent)
    .where(and(eq(calendarEvent.workspaceId, ctx.workspaceId), eq(calendarEvent.accountId, accountId)))
}
