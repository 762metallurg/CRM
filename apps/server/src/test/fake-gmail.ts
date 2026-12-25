// The part of the Gmail API that Nytka calls, over the mail a test puts in the mailbox.

export interface FakeMail {
  id: string
  threadId: string
  from: string
  to: string
  cc?: string
  subject: string
  text: string
  sentAt: Date
}

export interface FakeMailbox {
  mail: FakeMail[]
  /** What was sent, decoded from `raw`. */
  sent: { id: string; threadId: string; raw: string }[]
}

const encode = (text: string) => Buffer.from(text).toString('base64url')

/** Understands the `from:`, `to:`, `cc:` and `after:<seconds>` terms of a search. */
function matches(mail: FakeMail, query: string) {
  const terms = [...query.matchAll(/\b(from|to|cc):"?([^\s"(){}]+)/g)]
  const after = /\bafter:(\d+)/.exec(query)?.[1]
  if (after && mail.sentAt.getTime() / 1000 <= Number(after)) return false
  return terms.length === 0 || terms.some(([, field, value = '']) => mail[field as 'from']?.includes(value))
}

export function fakeGmail(box: FakeMailbox, method: string, path: string, url: URL, body: string) {
  if (method === 'GET' && path === '/messages') {
    const found = box.mail.filter((mail) => matches(mail, url.searchParams.get('q') ?? ''))
    return { messages: found.map(({ id, threadId }) => ({ id, threadId })), resultSizeEstimate: found.length }
  }
  if (method === 'POST' && path === '/messages/send') {
    const { raw, threadId } = JSON.parse(body) as { raw: string; threadId?: string }
    const id = `sent-${box.sent.length + 1}`
    const sent = { id, threadId: threadId ?? id, raw: Buffer.from(raw, 'base64url').toString('utf8') }
    box.sent.push(sent)
    return { id, threadId: sent.threadId, labelIds: ['SENT'] }
  }
  const mail = method === 'GET' && box.mail.find((one) => path === `/messages/${one.id}`)
  if (!mail) return null
  const headers = Object.entries({
    From: mail.from,
    To: mail.to,
    Cc: mail.cc,
    Subject: mail.subject,
    Date: mail.sentAt.toUTCString(),
    'Message-ID': `<${mail.id}@mail.example>`,
  }).flatMap(([name, value]) => (value ? [{ name, value }] : []))
  return {
    id: mail.id,
    threadId: mail.threadId,
    labelIds: ['INBOX'],
    internalDate: String(mail.sentAt.getTime()),
    payload: { mimeType: 'text/plain', headers, body: { size: mail.text.length, data: encode(mail.text) } },
  }
}
