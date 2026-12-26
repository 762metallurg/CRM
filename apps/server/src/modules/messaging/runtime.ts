import type { ChatProvider } from '@nytka/shared'
import type { ChannelAdapter } from '../../integrations/channel.ts'
import type { EmailAdapter } from '../../integrations/email.ts'
import { simulator } from '../../integrations/simulator/adapter.ts'
import { type TelegramApi, telegramApi } from '../../integrations/telegram/adapter.ts'
import type { Config } from '../../platform/config.ts'
import { createSecretBox, type SecretBox } from '../../platform/crypto.ts'
import { createEvents, type Events } from '../../platform/events.ts'
import type { Jobs } from '../../platform/jobs.ts'

/** What messaging needs besides the database. */
export interface Messaging {
  box: SecretBox
  events: Events
  jobs: Jobs
  telegram: TelegramApi
  adapters: Record<ChatProvider, ChannelAdapter>
  /** For sending email; null when Google is not set up. Filled by `createGoogle`. */
  email: {
    adapter: EmailAdapter
    accessToken(accountId: string, options?: { fresh?: boolean }): Promise<string>
  } | null
  /** Where Telegram delivers to; null where it cannot reach the server, which then asks instead. */
  webhookBase: string | null
  /** Told when accounts are connected or removed, to start and stop polling. */
  accountsChanged(): void
}

const noJobs: Jobs = { sendMessage: async () => {}, emit: async () => {}, checkRules: async () => {} }

export function createMessaging(config: Config, jobs: Partial<Jobs> = {}): Messaging {
  const telegram = telegramApi(config.telegramApiUrl)
  return {
    box: createSecretBox(config.encryptionKey),
    events: createEvents(),
    jobs: { ...noJobs, ...jobs },
    telegram,
    adapters: { telegram, simulator },
    email: null,
    webhookBase: config.appUrl.startsWith('https://') ? config.appUrl : null,
    accountsChanged: () => {},
  }
}
