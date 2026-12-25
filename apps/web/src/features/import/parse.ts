import Papa from 'papaparse'
import { decodeText, detectDelimiter } from './csv.ts'

export interface Sheet {
  headers: string[]
  /** `line` is the row number a spreadsheet shows, so the report can point at it. */
  rows: { line: number; cells: string[] }[]
}

export function parseSheet(buffer: ArrayBuffer): Sheet {
  let text = decodeText(buffer)
  // A workbook (.xlsx is a zip) or other binary file would otherwise "decode" into nonsense rows.
  if (text.startsWith('PK\u0003\u0004') || text.includes('\u0000')) throw new Error('not a text file')
  // Excel's own hint line naming the separator.
  const hint = /^sep=(.)\r?\n/i.exec(text)
  if (hint) text = text.slice(hint[0].length)
  const { data } = Papa.parse<string[]>(text, { delimiter: hint?.[1] ?? detectDelimiter(text) })
  const all = data.map((cells, i) => ({ line: i + 1 + (hint ? 1 : 0), cells: cells.map((c) => c.trim()) }))
  const [header, ...rows] = all.filter((row) => row.cells.some(Boolean))
  return { headers: header?.cells ?? [], rows }
}
