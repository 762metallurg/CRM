// The RFC 5322 text of an outgoing email. Every value that goes into a header is checked or encoded here, so that
// nothing typed by a person or copied from someone's mail can add a header of its own.
import type { OutgoingEmail } from '../email.ts'
import { oneLine } from './text.ts'

const plainAddress = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9.-]+$/
const messageId = /^<[!-;=?-~]+>$/
/** Enough to keep a thread together; a long one would make an ever longer header. */
const maxReferences = 20

export class UnsendableAddress extends Error {}

function address(value: string) {
  if (!plainAddress.test(value)) throw new UnsendableAddress()
  return value
}

/** Text in a header: as it is when plain, else RFC 2047 words of at most 75 characters, cut between characters. */
export function headerText(value: string) {
  const text = oneLine(value).toWellFormed()
  if (/^[ -~]*$/.test(text) && !text.includes('=?') && text.length <= 200) return text
  const words: string[] = []
  let chunk = ''
  const flush = () => {
    if (chunk) words.push(`=?UTF-8?B?${Buffer.from(chunk).toString('base64')}?=`)
    chunk = ''
  }
  for (const char of text) {
    // 45 bytes are 60 characters of base64, which with the wrapping fits in 75.
    if (Buffer.byteLength(chunk + char) > 45) flush()
    chunk += char
  }
  flush()
  return words.join('\r\n ')
}

export function buildMime(email: OutgoingEmail) {
  const references = (email.references ?? []).filter((id) => messageId.test(id)).slice(-maxReferences)
  const headers = [
    `From: ${address(email.from)}`,
    `To: ${email.to.map(address).join(',\r\n ')}`,
    `Subject: ${headerText(email.subject)}`,
    messageId.test(email.messageId) && `Message-ID: ${email.messageId}`,
    email.inReplyTo && messageId.test(email.inReplyTo) && `In-Reply-To: ${email.inReplyTo}`,
    references.length > 0 && `References: ${references.join('\r\n ')}`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset="UTF-8"',
    'Content-Transfer-Encoding: base64',
  ].filter(Boolean)
  const body = Buffer.from(email.text.replace(/\r\n?|\n/g, '\r\n')).toString('base64')
  return `${headers.join('\r\n')}\r\n\r\n${body.replace(/.{76}/g, '$&\r\n')}`
}
