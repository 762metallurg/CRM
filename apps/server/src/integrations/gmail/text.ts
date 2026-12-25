// Turns what mail carries (encoded headers, address lists, HTML) into plain values. Everything here reads text
// written by strangers, so it works in one pass and never throws.
import type { EmailAddress } from '../email.ts'

/** Longer bodies are cut: an email this long is a newsletter or a paste, and every thread loads its text. */
const maxBody = 100_000

/** Control characters, which PostgreSQL refuses (NUL) or which have no place in a header. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: removing them is the point
const controls = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g
export const oneLine = (value: string) =>
  value
    .replace(controls, '')
    .replace(/[\t\r\n]+/g, ' ')
    .trim()

/** Bytes in the charset the mail names. UTF-8 is tried first, since Gmail may already have converted them. */
export function decodeBytes(bytes: Uint8Array, charset: string | null) {
  const named = charset?.toLowerCase() ?? 'utf-8'
  // Seven-bit, so it would pass for UTF-8.
  if (!named.startsWith('iso-2022')) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
    } catch {}
  }
  try {
    return new TextDecoder(named).decode(bytes)
  } catch {
    return new TextDecoder().decode(bytes)
  }
}

/** RFC 2047 words such as `=?UTF-8?B?...?=` in a header. */
export function decodeWords(value: string) {
  return (
    value
      // Space between two encoded words is not part of the text.
      .replace(/(\?=)\s+(?==\?)/g, '$1')
      .replace(
        /=\?([^?\s*]+)(?:\*[^?\s]*)?\?([bqBQ])\?([^?\s]*)\?=/g,
        (_, charset: string, encoding: string, text: string) => {
          const bytes =
            encoding.toLowerCase() === 'b'
              ? Buffer.from(text, 'base64')
              : Buffer.from(
                  text
                    .replace(/_/g, ' ')
                    .replace(/=([0-9A-Fa-f]{2})/g, (_match, hex) => String.fromCharCode(Number.parseInt(hex, 16))),
                  'latin1',
                )
          return decodeBytes(bytes, charset)
        },
      )
  )
}

const addressShape = /^[^\s<>()[\]",;:\\]+@[^\s<>()[\]",;:\\@]+$/

/**
 * The addresses of a `From`, `To` or `Cc` header. An address in angle brackets wins over anything that only looks
 * like one in the name, so that a sender cannot pass for somebody else.
 */
export function parseAddresses(header: string): EmailAddress[] {
  const found: EmailAddress[] = []
  let name = ''
  let bracket: string | null = null
  let quoted = false
  let inBracket = false
  let comment = 0

  const push = () => {
    const address = (bracket ?? name).trim().toLowerCase()
    const label = bracket === null ? '' : oneLine(decodeWords(name.trim()))
    if (addressShape.test(address)) found.push({ address: oneLine(address), name: label || null })
    name = ''
    bracket = null
    inBracket = false
  }

  for (let i = 0; i < header.length; i++) {
    const char = header[i] as string
    const add = (text: string) => {
      if (comment) return
      if (inBracket) bracket += text
      else name += text
    }
    if (char === '\\' && (quoted || comment)) add(header[++i] ?? '')
    else if (quoted) {
      if (char === '"') quoted = false
      else add(char)
    } else if (char === '(') comment++
    else if (char === ')' && comment) comment--
    else if (comment) continue
    else if (char === '"') quoted = true
    else if (char === '<') {
      inBracket = true
      bracket = ''
    } else if (char === '>') inBracket = false
    else if ((char === ',' || char === ';') && !inBracket) push()
    // The start of a group, such as `undisclosed-recipients:`.
    else if (char === ':' && !inBracket) name = ''
    else add(char)
  }
  push()
  return found
}

const entities: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  laquo: '«',
  raquo: '»',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  bull: '•',
  middot: '·',
  copy: '©',
  reg: '®',
  trade: '™',
  euro: '€',
  zwnj: '',
  zwj: '',
  shy: '',
}

const decodeEntities = (text: string) =>
  text.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (whole, body: string) => {
    if (body[0] !== '#') return entities[body.toLowerCase()] ?? whole
    const code =
      body[1]?.toLowerCase() === 'x' ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10)
    // Half of a surrogate pair cannot be stored.
    return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : ''
  })

/** Elements whose content is not text to read. */
const unread = new Set(['head', 'script', 'style', 'title', 'template', 'noscript', 'svg'])
const blocks = new Set(
  'address article aside blockquote br caption center dd div dl dt footer h1 h2 h3 h4 h5 h6 header hr li main nav ol p pre section table tbody tfoot thead tr ul'.split(
    ' ',
  ),
)

/** The words of an HTML mail. The markup is dropped, never rendered or kept. */
export function htmlToText(html: string) {
  const out: string[] = []
  // ASCII only: `toLowerCase` can change the length, and the positions have to match.
  const lower = html.replace(/[A-Z]+/g, (letters) => letters.toLowerCase())
  // Looked for once each, or a mail full of unclosed tags would be read again for every one.
  const unclosed = new Set<string>()
  let at = 0
  while (at < html.length) {
    const open = html.indexOf('<', at)
    // Line breaks in the source mean nothing in HTML.
    out.push(decodeEntities(html.slice(at, open < 0 ? html.length : open).replace(/\s+/g, ' ')))
    if (open < 0) break
    if (html.startsWith('<!--', open)) {
      const end = html.indexOf('-->', open + 4)
      at = end < 0 ? html.length : end + 3
      continue
    }
    const tag = /^<(\/?)([a-z][a-z0-9]*)|^<[!?/]/.exec(lower.slice(open, open + 32))
    if (!tag) {
      out.push('<')
      at = open + 1
      continue
    }
    let end = open + 1
    let quote = ''
    for (; end < html.length; end++) {
      const char = html[end] as string
      if (quote) {
        if (char === quote) quote = ''
      } else if (char === '>') break
      // Quotes count only around a value, so a stray apostrophe does not swallow the rest.
      else if ((char === '"' || char === "'") && html[end - 1] === '=') quote = char
    }
    at = end + 1
    const [, closing, name = ''] = tag
    if (unread.has(name) && !closing && !unclosed.has(name)) {
      const close = lower.indexOf(`</${name}`, at)
      // Never closed: the rest is not skipped, or one broken tag would empty the mail.
      if (close >= 0) at = close
      else unclosed.add(name)
    } else if (blocks.has(name)) out.push('\n')
    else if (name === 'td' || name === 'th') out.push(' ')
  }
  return out.join('')
}

const attribution = /(wrote|пише|писав|писала|писав\(ла\)|написав|написала|пишет|писал|писала)\s*:$/i
const attributionStart = /^(on |\d|(пн|вт|ср|чт|пт|сб|нд|вс),)/i

/**
 * Cuts the earlier mail quoted under a reply, but only where it cannot be mistaken: a last block of `>` lines
 * with the usual "... wrote:" line above it, and something written before that.
 */
export function stripQuoted(text: string) {
  const lines = text.split('\n')
  let start = lines.length
  while (start > 0 && (lines[start - 1]?.startsWith('>') || !lines[start - 1]?.trim())) start--
  if (!lines.slice(start).some((line) => line.startsWith('>'))) return text
  let head = start - 1
  const last = lines[head]?.trim() ?? ''
  if (!attribution.test(last) || !/[<@\d]/.test(last)) {
    // Gmail wraps a long attribution line in two.
    const joined = `${lines[head - 1]?.trim() ?? ''} ${last}`
    if (!attribution.test(last) || !attributionStart.test(joined) || !/[<@\d]/.test(joined)) return text
    head--
  } else if (!attributionStart.test(last) && attributionStart.test(lines[head - 1]?.trim() ?? '')) head--
  const kept = lines.slice(0, head).join('\n').trimEnd()
  return kept || text
}

/** The stored form of a body. */
export function cleanBody(text: string) {
  const tidy = text
    .replace(/\r\n?/g, '\n')
    .replace(controls, '')
    .replace(/\u00a0/g, ' ')
    .split('\n')
    .map((line) => line.trimEnd())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  // `toWellFormed`: the cut must not leave half a character.
  return stripQuoted(tidy).slice(0, maxBody).toWellFormed()
}
