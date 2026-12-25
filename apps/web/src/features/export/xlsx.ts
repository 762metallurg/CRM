import writeXlsxFile, { type Row } from 'write-excel-file/universal'
import { columnWidths, formatDate, type Table } from './table.ts'

/** Excel dates carry no time zone, so the Kyiv wall-clock time is written as if it were UTC. */
export const wallClock = (date: Date) => new Date(`${formatDate(date).replace(' ', 'T')}Z`)

export function toXlsx(table: Table) {
  const header: Row = table.headers.map((value) => ({ value, fontWeight: 'bold', backgroundColor: '#E2E8F0' }))
  const rows: Row[] = table.rows.map((row) =>
    row.map((value) => {
      if (value instanceof Date) return { value: wallClock(value), type: Date, format: 'yyyy-mm-dd hh:mm' }
      // A string cell is never run as a formula; "@" also keeps a phone as text when the cell is edited.
      return value ? { value, type: String, format: '@' } : null
    }),
  )
  return writeXlsxFile([header, ...rows], {
    // Excel refuses these characters in a sheet name, and more than 31 of them.
    sheet: table.title.replace(/[\\/?*:[\]]/g, ' ').slice(0, 31),
    columns: columnWidths(table).map((width) => ({ width })),
    stickyRowsCount: 1,
  }).toBlob()
}
