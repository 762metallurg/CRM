// What every table format (CSV, XLSX, PDF) is written from.

export interface Table {
  title: string
  headers: string[]
  /** A `Date` cell is a moment in time; each format shows it as Kyiv wall-clock time. */
  rows: (string | Date)[][]
}

const kyiv = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Kyiv' })

/** "2026-12-25 14:30", which spreadsheets recognise as a date. */
export const formatDate = (date: Date) => kyiv.format(date)

export const textRows = ({ headers, rows }: Table) => [
  headers,
  ...rows.map((row) => row.map((cell) => (cell instanceof Date ? formatDate(cell) : cell))),
]

/** A width in characters for each column, from what is in it. */
export function columnWidths(table: Table) {
  const widths = table.headers.map((header) => header.length)
  for (const row of textRows(table))
    row.forEach((cell, column) => {
      widths[column] = Math.max(widths[column] ?? 0, cell.length)
    })
  return widths.map((width) => Math.min(width + 2, 50))
}
