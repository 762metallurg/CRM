// Reading CSV the way spreadsheet programs, Excel above all, produce it.

/** UTF-8 or UTF-16 as marked, then UTF-8 if the bytes are valid, else Windows-1251 (Ukrainian Excel's "CSV"). */
export function decodeText(buffer: ArrayBuffer) {
  const [a, b] = new Uint8Array(buffer, 0, Math.min(2, buffer.byteLength))
  if (a === 0xff && b === 0xfe) return new TextDecoder('utf-16le').decode(buffer)
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buffer)
  } catch {
    return new TextDecoder('windows-1251').decode(buffer)
  }
}

/** The separator used most in the header line, outside quotes. Values further down cannot mislead it. */
export function detectDelimiter(text: string) {
  const counts: Record<string, number> = { '\t': 0, ';': 0, ',': 0, '|': 0 }
  let quoted = false
  for (const char of text) {
    if (char === '"') quoted = !quoted
    else if (!quoted && (char === '\n' || char === '\r')) break
    else if (!quoted && char in counts) counts[char] = (counts[char] ?? 0) + 1
  }
  const [best] = Object.entries(counts).sort((x, y) => y[1] - x[1])
  return best && best[1] > 0 ? best[0] : ','
}
