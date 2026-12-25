// Writing CSV the way spreadsheet programs, Excel above all, expect it.

/**
 * A spreadsheet runs a cell starting like a formula, and turns a bare run of digits such as a phone into a number
 * ("1.23E+10", leading zeros lost). A leading tab keeps either as text, and import trims it away again.
 */
const asText = (value: string) =>
  /^[=+\-@\t\r＝＋－＠]/.test(value) || /^(?=0\d|(?:\D*\d){7})[\d\s()]+$/.test(value) ? `\t${value}` : value

/** Starts with a byte order mark so Excel reads it as UTF-8. Every cell is quoted. */
export function toCsv(rows: string[][], delimiter: string) {
  const line = (cells: string[]) => cells.map((cell) => `"${asText(cell).replaceAll('"', '""')}"`).join(delimiter)
  return `\uFEFF${rows.map(line).join('\r\n')}\r\n`
}

/** Excel splits on the system list separator, which is ";" where the comma is the decimal mark. */
export const delimiterFor = (locale: string) => (locale.startsWith('uk') ? ';' : ',')

export const csvBlob = (content: string) => new Blob([content], { type: 'text/csv;charset=utf-8' })
