// What Nytka needs from a mailbox. Provider types stay inside their own folder.

export interface EmailAddress {
  /** Lower case. */
  address: string
  name: string | null
}

export interface EmailMessage {
  /** The provider's id, unique within the mailbox. */
  externalId: string
  threadId: string
  /** The `Message-ID`, `In-Reply-To` and `References` headers, which keep replies in their thread. */
  messageId: string | null
  inReplyTo: string | null
  references: string[]
  from: EmailAddress
  to: EmailAddress[]
  cc: EmailAddress[]
  subject: string
  /** Plain text. HTML mail is converted; markup never leaves the adapter. */
  text: string
  sentAt: Date
}

export interface OutgoingEmail {
  to: string[]
  subject: string
  text: string
  /** For a reply. */
  threadId?: string
  inReplyTo?: string
  references?: string[]
}

export interface EmailAdapter {
  /**
   * Ids of the messages from or to any of these addresses since a moment, and of no others: the rest of the
   * mailbox is never asked for.
   */
  find(
    token: string,
    query: { addresses: string[]; after: Date; pageToken?: string },
  ): Promise<{ ids: string[]; nextPageToken: string | null }>
  /** Null when it is gone, or is a draft or spam. */
  get(token: string, externalId: string): Promise<EmailMessage | null>
  send(token: string, email: OutgoingEmail): Promise<{ externalId: string; threadId: string }>
}
