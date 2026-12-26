// Gmail API: https://developers.google.com/workspace/gmail/api/reference/rest
import { z } from 'zod'
import type { GoogleConfig } from '../../platform/config.ts'
import type { EmailAdapter, EmailMessage } from '../email.ts'
import { GoogleError, googleRequest } from '../google/http.ts'
import { buildMime, UnsendableAddress } from './mime.ts'
import { cleanBody, decodeBytes, decodeWords, htmlToText, oneLine, parseAddresses } from './text.ts'

interface Part {
  mimeType?: string
  filename?: string
  headers?: { name: string; value: string }[]
  body?: { data?: string; attachmentId?: string; size?: number }
  parts?: Part[]
}

const part: z.ZodType<Part> = z.object({
  mimeType: z.string().optional(),
  filename: z.string().optional(),
  headers: z.array(z.object({ name: z.string(), value: z.string() })).optional(),
  body: z
    .object({ data: z.string().optional(), attachmentId: z.string().optional(), size: z.number().optional() })
    .optional(),
  parts: z.lazy(() => z.array(part)).optional(),
})

const listSchema = z.object({
  messages: z.array(z.object({ id: z.string() })).optional(),
  nextPageToken: z.string().optional(),
})
const messageSchema = z.object({
  id: z.string(),
  threadId: z.string(),
  labelIds: z.array(z.string()).optional(),
  /** When Gmail received it, in milliseconds. */
  internalDate: z.coerce.number().int().nonnegative(),
  payload: part,
})
const attachmentSchema = z.object({ data: z.string() })
const sentSchema = z.object({ id: z.string(), threadId: z.string() })

/** Drafts are not mail yet, and spam and the bin are not copied. */
const skippedLabels = ['DRAFT', 'SPAM', 'TRASH', 'CHAT']
/** A text part larger than this is left out rather than fetched. */
const maxPartBytes = 1_000_000
/**
 * What may stand in a search term. Anything else, such as a space, quote or bracket, would change what the search
 * means, and could ask for other people's mail.
 */
const searchable = /^[\p{L}\p{N}._%+'=&-]+@[\p{L}\p{N}.-]+$/u

const headerOf = (of: Part, name: string) =>
  of.headers?.find((header) => header.name.toLowerCase() === name)?.value ?? ''

/** Message ids, without the control characters that PostgreSQL would refuse. */
const ids = (value: string) =>
  oneLine(value)
    .toWellFormed()
    .match(/<[^<>\s]+>/g) ?? []

export function gmailAdapter(config: GoogleConfig): EmailAdapter {
  const base = config.urls.gmail

  /** The text of a part and what is inside it. */
  async function textOf(token: string, messageId: string, of: Part): Promise<string> {
    // An attached file, even a text one, is not the letter.
    if (of.filename) return ''
    const type = of.mimeType?.toLowerCase() ?? ''
    if (type.startsWith('multipart/')) {
      const parts = of.parts ?? []
      if (type === 'multipart/alternative') {
        // The same letter in several forms: the plain one if it says anything.
        for (const one of [...parts].sort((a) => (a.mimeType?.toLowerCase() === 'text/plain' ? -1 : 1))) {
          const text = await textOf(token, messageId, one)
          if (text.trim()) return text
        }
        return ''
      }
      const texts: string[] = []
      for (const one of parts) texts.push(await textOf(token, messageId, one))
      return texts.filter((text) => text.trim()).join('\n\n')
    }
    if (type !== 'text/plain' && type !== 'text/html') return ''
    let data = of.body?.data
    if (!data && of.body?.attachmentId && (of.body.size ?? 0) <= maxPartBytes) {
      const url = `${base}/messages/${encodeURIComponent(messageId)}/attachments/${encodeURIComponent(of.body.attachmentId)}`
      data = (await googleRequest(url, { token, schema: attachmentSchema })).data
    }
    if (!data) return ''
    const charset = /charset="?([^\s";]+)/i.exec(headerOf(of, 'content-type'))?.[1] ?? null
    const text = decodeBytes(Buffer.from(data, 'base64url'), charset)
    return type === 'text/html' ? htmlToText(text) : text
  }

  return {
    async find(token, { addresses, after, pageToken }) {
      const terms = addresses
        .filter((address) => searchable.test(address))
        .flatMap((address) => ['from', 'to', 'cc', 'bcc'].map((field) => `${field}:${address}`))
      // Without a term the search would be the whole mailbox.
      if (terms.length === 0) return { ids: [], nextPageToken: null }
      const found = await googleRequest(`${base}/messages`, {
        token,
        // Braces mean "any of these"; seconds, unlike a date, have no time zone.
        query: { q: `{${terms.join(' ')}} after:${Math.floor(after.getTime() / 1000)}`, maxResults: 100, pageToken },
        schema: listSchema,
      })
      return { ids: found.messages?.map((one) => one.id) ?? [], nextPageToken: found.nextPageToken ?? null }
    },

    async get(token, externalId): Promise<EmailMessage | null> {
      let found: z.infer<typeof messageSchema>
      try {
        found = await googleRequest(`${base}/messages/${encodeURIComponent(externalId)}`, {
          token,
          query: { format: 'full' },
          schema: messageSchema,
        })
      } catch (error) {
        if (error instanceof GoogleError && error.status === 404) return null
        throw error
      }
      const labels = found.labelIds ?? []
      if (labels.some((label) => skippedLabels.includes(label))) return null
      const { payload } = found
      const [from] = parseAddresses(headerOf(payload, 'from'))
      if (!from) return null
      return {
        externalId: found.id,
        threadId: found.threadId,
        messageId: ids(headerOf(payload, 'message-id'))[0] ?? null,
        inReplyTo: ids(headerOf(payload, 'in-reply-to'))[0] ?? null,
        references: ids(headerOf(payload, 'references')),
        from,
        to: parseAddresses(headerOf(payload, 'to')),
        cc: parseAddresses(headerOf(payload, 'cc')),
        bcc: parseAddresses(headerOf(payload, 'bcc')),
        replyTo: parseAddresses(headerOf(payload, 'reply-to')),
        sent: labels.includes('SENT'),
        subject: oneLine(decodeWords(headerOf(payload, 'subject'))).toWellFormed(),
        text: cleanBody(await textOf(token, found.id, payload)),
        sentAt: new Date(found.internalDate),
      }
    },

    async send(token, email) {
      let raw: string
      try {
        raw = Buffer.from(buildMime(email)).toString('base64url')
      } catch (error) {
        if (error instanceof UnsendableAddress) throw new GoogleError(400, 'invalid_address')
        throw error
      }
      const sent = await googleRequest(`${base}/messages/send`, {
        token,
        method: 'POST',
        json: { raw, threadId: email.threadId },
        schema: sentSchema,
      })
      return { externalId: sent.id, threadId: sent.threadId }
    },
  }
}
