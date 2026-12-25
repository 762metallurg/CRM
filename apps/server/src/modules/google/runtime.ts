import type { CalendarAdapter } from '../../integrations/calendar.ts'
import { ProviderError } from '../../integrations/channel.ts'
import type { EmailAdapter } from '../../integrations/email.ts'
import { gmailAdapter } from '../../integrations/gmail/adapter.ts'
import { GoogleError } from '../../integrations/google/http.ts'
import { refreshAccess } from '../../integrations/google/oauth.ts'
import { googleCalendarAdapter } from '../../integrations/google-calendar/adapter.ts'
import type { Config, GoogleConfig } from '../../platform/config.ts'
import type { Db } from '../../platform/db.ts'
import { googleAccountById, type Messaging, markGoogleExpired } from '../messaging/index.ts'

export interface Google {
  /** Null when the feature is not set up on this server. */
  setup: { config: GoogleConfig; mail: EmailAdapter; calendar: CalendarAdapter } | null
  /** A current access token, refreshed when needed. Throws a `ProviderError`. */
  accessToken(accountId: string, options?: { fresh?: boolean }): Promise<string>
  /** Asks for a sync soon. Set once the job queue runs. */
  requestSync(accountId: string): Promise<void>
}

export function createGoogle(db: Db, config: Config, messaging: Messaging): Google {
  const settings = config.google
  const setup = settings && {
    config: settings,
    mail: gmailAdapter(settings),
    calendar: googleCalendarAdapter(settings),
  }
  const cache = new Map<string, { sealed: string; token: string; until: number }>()

  async function accessToken(accountId: string, { fresh = false } = {}) {
    const account = await googleAccountById(db, accountId)
    if (!setup || !account) throw new ProviderError('UNAVAILABLE')
    // Taken off the list since it was connected.
    if (!setup.config.allowedEmails.has(account.email)) throw new ProviderError('BLOCKED')
    const { sealedToken } = account
    if (!sealedToken) throw new ProviderError('INVALID_TOKEN')
    const cached = cache.get(accountId)
    if (!fresh && cached?.sealed === sealedToken && cached.until > Date.now()) return cached.token

    cache.delete(accountId)
    let refreshToken: string
    try {
      refreshToken = messaging.box.open(sealedToken, accountId)
    } catch {
      // Sealed with another key, as after copying a database.
      await markGoogleExpired(db, accountId, sealedToken)
      throw new ProviderError('INVALID_TOKEN')
    }
    try {
      const tokens = await refreshAccess(setup.config, refreshToken)
      const until = Date.now() + (tokens.expires_in - 60) * 1000
      cache.set(accountId, { sealed: sealedToken, token: tokens.access_token, until })
      return tokens.access_token
    } catch (error) {
      // Revoked, expired or the password changed. Anything else may pass by itself.
      if (error instanceof GoogleError && error.reason === 'invalid_grant') {
        await markGoogleExpired(db, accountId, sealedToken)
      }
      throw error
    }
  }

  if (setup) messaging.email = { adapter: setup.mail, accessToken }
  return { setup, accessToken, requestSync: async () => {} }
}
