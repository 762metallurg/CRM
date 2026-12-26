// The part of the Gmail API that Nytka calls, over the mail a test puts in the mailbox.

export interface FakeMail {
  id: string
  threadId: string
  from: string
  to: string
  cc?: string
  bcc?: string
  replyTo?: string
  subject: string
  text: string
  sentAt: Date
  /** `INBOX` when not given. */
  labels?: string[]
  /** `<id@mail.example>` when not given. */
  messageId?: string
  inReplyTo?: string
  references?: string
  /** A whole MIME tree instead of the plain `text`. */
  payload?: object
  /** Bodies too large to come with the message, by attachment id. */
  attachments?: Record<string, string>
}

export interface FakeMailbox {
  mail: FakeMail[]
  /** What was sent, decoded from `raw`. */
  sent: { id: string; threadId: string; raw: string }[]
  /** Every search made and every message fetched. */
  queries?: string[]
  fetched?: string[]
  /** As Gmail may: the sent message gets a `Message-ID` of Gmail's own. */
  rewritesMessageId?: boolean
  /** The next send is refused with this status. */
  sendStatus?: number
}

const encode = (text: string) => Buffer.from(text).toString('base64url')

/** Understands `from:`, `to:`, `cc:`, `bcc:` (any of them may match) and `after:<seconds>`. Loose, as Gmail is. */
function matches(mail: FakeMail, query: string) {
  const terms = [...query.matchAll(/\b(from|to|cc|bcc):"?([^\s"(){}]+)/g)]
  const after = /\bafter:(\d+)/.exec(query)?.[1]
  if (after && mail.sentAt.getTime() / 1000 <= Number(after)) return false
  return (
    terms.length === 0 || terms.some(([, field, value = '']) => mail[field as 'from']?.toLowerCase().includes(value))
  )
}

/** The headers and the decoded body of a sent message. */
export function parseRaw(raw: string) {
  const split = raw.indexOf('\r\n\r\n')
  const headers = Object.fromEntries(
    raw
      .slice(0, split)
      // Folded lines go on with a space.
      .replace(/\r\n(?=[ \t])/g, '')
      .split('\r\n')
      .map((line) => [line.slice(0, line.indexOf(':')), line.slice(line.indexOf(':') + 2)]),
  ) as Record<string, string>
  return { headers, text: Buffer.from(raw.slice(split + 4), 'base64').toString('utf8') }
}

export function fakeGmail(box: FakeMailbox, method: string, path: string, url: URL, body: string) {
  if (method === 'GET' && path === '/messages') {
    const query = url.searchParams.get('q') ?? ''
    box.queries?.push(query)
    const found = box.mail
      .filter((mail) => matches(mail, query))
      .sort((a, b) => b.sentAt.getTime() - a.sentAt.getTime())
    const start = Number(url.searchParams.get('pageToken') ?? 0)
    const end = start + Number(url.searchParams.get('maxResults') ?? 100)
    return {
      messages: found.slice(start, end).map(({ id, threadId }) => ({ id, threadId })),
      nextPageToken: end < found.length ? String(end) : undefined,
      resultSizeEstimate: found.length,
    }
  }
  if (method === 'POST' && path === '/messages/send') {
    if (box.sendStatus) {
      const status = box.sendStatus
      box.sendStatus = undefined
      return { status }
    }
    const { raw, threadId } = JSON.parse(body) as { raw: string; threadId?: string }
    const id = `sent-${box.sent.length + 1}-${Date.now()}`
    const sent = { id, threadId: threadId ?? `thread-${id}`, raw: Buffer.from(raw, 'base64url').toString('utf8') }
    box.sent.push(sent)
    // It is in the mailbox from now on, as anything sent is.
    const { headers, text } = parseRaw(sent.raw)
    box.mail.push({
      id,
      threadId: sent.threadId,
      from: headers.From ?? '',
      to: headers.To ?? '',
      subject: headers.Subject ?? '',
      text,
      sentAt: new Date(),
      labels: ['SENT'],
      messageId: box.rewritesMessageId ? `<${id}@mail.gmail.example>` : headers['Message-ID'],
    })
    return { id, threadId: sent.threadId, labelIds: ['SENT'] }
  }
  const [, messageId, attachmentId = ''] = /^\/messages\/([^/]+)\/attachments\/([^/]+)$/.exec(path) ?? []
  if (method === 'GET' && messageId) {
    const text = box.mail.find((one) => one.id === messageId)?.attachments?.[attachmentId]
    return text === undefined ? null : { size: text.length, data: encode(text) }
  }
  const mail = method === 'GET' && box.mail.find((one) => path === `/messages/${one.id}`)
  if (!mail) return null
  box.fetched?.push(mail.id)
  const headers = Object.entries({
    From: mail.from,
    To: mail.to,
    Cc: mail.cc,
    Bcc: mail.bcc,
    'Reply-To': mail.replyTo,
    Subject: mail.subject,
    Date: mail.sentAt.toUTCString(),
    'Message-ID': mail.messageId ?? `<${mail.id}@mail.example>`,
    'In-Reply-To': mail.inReplyTo,
    References: mail.references,
  }).flatMap(([name, value]) => (value ? [{ name, value }] : []))
  return {
    id: mail.id,
    threadId: mail.threadId,
    labelIds: mail.labels ?? ['INBOX'],
    internalDate: String(mail.sentAt.getTime()),
    payload: mail.payload
      ? { ...mail.payload, headers }
      : { mimeType: 'text/plain', headers, body: { size: mail.text.length, data: encode(mail.text) } },
  }
}
