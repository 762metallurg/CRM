// Mail threads as the Gmail sync would leave them, for tests of what shows them.
import { sql } from 'drizzle-orm'
import type { Db } from '../platform/db.ts'

export async function seedMailThread(
  db: Db,
  thread: { contactId: string; name: string; address: string; subject: string; text: string },
) {
  const { contactId, name, address, subject, text } = thread
  const owner = await db.execute<{ workspaceId: string }>(
    sql`select workspace_id as "workspaceId" from contact where id = ${contactId}`,
  )
  const workspaceId = owner.rows[0]?.workspaceId
  if (!workspaceId) throw new Error('no such contact')
  const { rows } = await db.execute<{ id: string }>(sql`
    insert into conversation (id, workspace_id, account_id, external_chat_id, contact_id, subject, name, username,
      preview, unread)
    select gen_random_uuid(), ${workspaceId}, id, gen_random_uuid()::text, ${contactId}, ${subject}, ${name},
      ${address}, ${text.slice(0, 200)}, 1
    from integration_account
    where workspace_id = ${workspaceId} and provider = 'google' and disconnected_at is null
    returning id`)
  const id = rows[0]?.id
  if (!id) throw new Error('no connected Google account to put the thread in')
  await db.execute(sql`
    insert into message (id, workspace_id, conversation_id, direction, body, subject, from_address, to_addresses,
      external_id, status)
    values (gen_random_uuid(), ${workspaceId}, ${id}, 'in', ${text}, ${subject}, ${address},
      array['inbox@gmail.example'], gen_random_uuid()::text, 'received')`)
  return id
}
