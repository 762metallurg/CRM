import type { TFunction } from 'i18next'
import { csvBlob, toCsv } from '../../lib/csv-write.ts'
import { contactsJson, contactsTable, type ExportedContact } from './contacts.ts'
import { formatDate, textRows } from './table.ts'

export const formats = ['xlsx', 'csv', 'pdf', 'json'] as const
export type Format = (typeof formats)[number]

/** The XLSX and PDF writers are large, so each is fetched only when its format is chosen. */
export async function contactsFile(format: Format, contacts: ExportedContact[], delimiter: string, t: TFunction) {
  if (format === 'json') return new Blob([contactsJson(contacts)], { type: 'application/json' })
  const table = contactsTable(contacts, t)
  if (format === 'csv') return csvBlob(toCsv(textRows(table), delimiter))
  if (format === 'xlsx') return (await import('./xlsx.ts')).toXlsx(table)
  const { toPdf } = await import('./pdf.ts')
  return toPdf(table, `${t('export.rows', { count: contacts.length })} · ${formatDate(new Date())}`)
}

export const fileName = (format: Format) => `nytka-contacts-${formatDate(new Date()).slice(0, 10)}.${format}`
