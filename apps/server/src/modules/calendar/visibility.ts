// Which copied meetings this person may see.
import { sql } from 'drizzle-orm'
import type { ServiceContext } from '../../platform/context.ts'
// Read-only joins: who the guests are and whose calendar it is.
import { contact, contactChannel } from '../contacts/schema.ts'
import { integrationAccount } from '../messaging/schema.ts'
import { calendarEvent, calendarEventContact } from './schema.ts'

/**
 * A member sees a meeting when a guest is a contact at an address the owner vouched for. The rest are the owner's
 * own appointments. Undefined for the owner, who sees all.
 */
export const meetingShared = (ctx: ServiceContext) =>
  ctx.role === 'owner'
    ? undefined
    : sql`exists (select 1 from ${calendarEventContact} as link
        inner join ${contact} as guest on guest.id = link.contact_id and guest.deleted_at is null
        inner join ${contactChannel} as ch on ch.contact_id = guest.id and ch.kind = 'email' and ch.vouched
        cross join jsonb_array_elements(${calendarEvent.attendees}) as attendee
        where link.workspace_id = ${ctx.workspaceId} and link.event_id = ${calendarEvent.id}
          and attendee->>'email' = ch.normalized and attendee->>'self' is distinct from 'true'
          and ch.normalized <> (select ${integrationAccount.externalId} from ${integrationAccount}
            where ${integrationAccount.id} = ${calendarEvent.accountId}))`
