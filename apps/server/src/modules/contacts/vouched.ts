// Which email addresses the owner stands behind. Only these open copied mail and meetings to members.
import { type SQL, sql } from 'drizzle-orm'
import { contact, contactChannel } from './schema.ts'

/** Whether a live contact of the workspace has an address the owner vouched for that `matches`. */
export const vouchedAddress = (workspaceId: string, matches: (address: SQL) => SQL) =>
  sql`exists (select 1 from ${contactChannel} as ch
    inner join ${contact} as person on person.id = ch.contact_id and person.deleted_at is null
    where ch.workspace_id = ${workspaceId} and ch.kind = 'email' and ch.vouched and ${matches(sql`ch.normalized`)})`
