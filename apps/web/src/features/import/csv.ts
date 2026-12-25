// Reading and writing CSV the way spreadsheet programs, Excel above all, produce and expect it.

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

/**
 * A spreadsheet runs a cell starting like this as a formula. A leading tab keeps it as text, also for phones
 * such as "+380…" that would otherwise turn into numbers, and import trims it away again.
 */
const escapeFormula = (value: string) => (/^[=+\-@\t\r＝＋－＠]/.test(value) ? `\t${value}` : value)

/** Starts with a byte order mark so Excel reads it as UTF-8. Every cell is quoted. */
export function toCsv(rows: string[][], delimiter: string) {
  const line = (cells: string[]) =>
    cells.map((cell) => `"${escapeFormula(cell).replaceAll('"', '""')}"`).join(delimiter)
  return `\uFEFF${rows.map(line).join('\r\n')}\r\n`
}

/** Excel splits on the system list separator, which is ";" where the comma is the decimal mark. */
export const delimiterFor = (locale: string) => (locale.startsWith('uk') ? ';' : ',')

export function downloadCsv(fileName: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: 'text/csv;charset=utf-8' }))
  const link = document.createElement('a')
  link.href = url
  link.download = fileName
  link.click()
  // Some browsers start reading the file only after the click returns.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
