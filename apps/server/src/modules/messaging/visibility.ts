// Which copied mail this person may see.
import { sql } from 'drizzle-orm'
import type { ServiceContext } from '../../platform/context.ts'
// Read-only joins: who a thread is with.
import { contact } from '../contacts/schema.ts'
import { vouchedAddress } from '../contacts/vouched.ts'
import { conversation, integrationAccount, message } from './schema.ts'

/**
 * A member sees a thread of Google mail when its contact is live and every message of it, their own aside, is to or
 * from an address the owner vouched for. It is all or nothing, so that the preview, the unread count and where a
 * reply goes cannot say anything about a message they may not read. Chats and made-up mail are not Google's, and
 * are everybody's. Undefined for the owner, who sees all.
 */
export const threadShared = (ctx: ServiceContext) => {
  if (ctx.role === 'owner') return undefined
  const ownAddress = sql`(select ${integrationAccount.externalId} from ${integrationAccount}
    where ${integrationAccount.id} = ${conversation.accountId})`
  const vouched = vouchedAddress(
    ctx.workspaceId,
    (address) => sql`${address} <> ${ownAddress} and (${address} = m.from_address
      or ${address} = any(m.to_addresses) or ${address} = any(m.cc_addresses))`,
  )
  return sql`(not exists (select 1 from ${integrationAccount} where ${integrationAccount.id} = ${conversation.accountId}
      and ${integrationAccount.provider} = 'google')
    or (exists (select 1 from ${contact} where ${contact.id} = ${conversation.contactId} and ${contact.deletedAt} is null)
      and not exists (select 1 from ${message} as m where m.workspace_id = ${ctx.workspaceId}
        and m.conversation_id = ${conversation.id} and m.author_id is distinct from ${ctx.userId}::uuid
        and not ${vouched})))`
}
