import { ProviderError } from '../../integrations/channel.ts'
import type { Db } from '../../platform/db.ts'
import type { Messaging } from './runtime.ts'

/**
 * Sends a saved outgoing email. Not written yet. Called by the send job, which has already claimed the
 * message and records the result. `messaging.email` has the adapter and the access token.
 */
export async function sendEmail(
  _db: Db,
  _messaging: Messaging,
  _send: { messageId: string; accountId: string },
): Promise<{ externalId: string }> {
  throw new ProviderError('UNAVAILABLE')
}
