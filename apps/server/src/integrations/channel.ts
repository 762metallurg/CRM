// What the inbox needs from any chat provider. Provider types stay inside their own folder.
import type { MessageKind } from '@nytka/shared'

export interface InboundMessage {
  chatId: string
  /** Unique within the chat, so that a repeated delivery is recognised. */
  externalId: string
  name: string
  username: string | null
  kind: MessageKind
  text: string
  sentAt: Date
}

export interface ChannelAdapter {
  /** Returns the provider's id for the sent message. */
  send(token: string, chatId: string, text: string): Promise<string>
}

/** A refusal from the provider. `code` is shown to the user in their language. */
export class ProviderError extends Error {
  readonly code: 'INVALID_TOKEN' | 'BLOCKED' | 'UNAVAILABLE'
  constructor(code: ProviderError['code']) {
    super(code)
    this.code = code
  }
}
