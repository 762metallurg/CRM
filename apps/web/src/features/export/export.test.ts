import type { TFunction } from 'i18next'
import { describe, expect, it } from 'vitest'
import { toCsv } from '../../lib/csv-write.ts'
import { contactsJson, contactsTable, type ExportedContact } from './contacts.ts'
import { columnWidths, textRows } from './table.ts'
import { toXlsx, wallClock } from './xlsx.ts'

const contacts: ExportedContact[] = [
  {
    name: 'Олена Коваль',
    companyName: null,
    ownerName: 'Іван',
    emails: ['olena@yavir.ua', 'o@x.ua'],
    phones: ['12345678900'],
    telegrams: [],
    lastActivityAt: '2026-07-01T09:30:00.000Z',
    createdAt: '2026-12-31T22:15:00.000Z',
  },
]
const table = contactsTable(contacts, ((key: string) => key) as unknown as TFunction)

describe('export', () => {
  it('shows times as Kyiv wall-clock time, in summer and winter', () => {
    expect(textRows(table)[1]?.slice(-2)).toEqual(['2026-07-01 12:30', '2027-01-01 00:15'])
    expect(wallClock(new Date('2026-07-01T09:30:00Z')).toISOString()).toBe('2026-07-01T12:30:00.000Z')
  })

  it('keeps digits as text in CSV, without touching dates or short numbers', () => {
    const cells = ['12345678900', '0671234567', '067 123 45 67', '(044) 123-45-67', '2026-07-01 12:30', '2024']
    expect(toCsv([cells], ';')).toBe(
      '\uFEFF"\t12345678900";"\t0671234567";"\t067 123 45 67";"(044) 123-45-67";"2026-07-01 12:30";"2024"\r\n',
    )
  })

  it('sizes columns to their content, within a limit', () => {
    expect(columnWidths({ title: '', headers: ['ab', 'c'], rows: [['abcdef', 'x'.repeat(200)]] })).toEqual([8, 50])
  })

  it('keeps lists and UTC times in JSON', () => {
    expect(JSON.parse(contactsJson(contacts))[0]).toMatchObject({
      company: null,
      emails: ['olena@yavir.ua', 'o@x.ua'],
      createdAt: '2026-12-31T22:15:00.000Z',
    })
  })

  it('makes a workbook', async () => {
    const bytes = new Uint8Array(await (await toXlsx(table)).arrayBuffer())
    expect([...bytes.slice(0, 2)]).toEqual([0x50, 0x4b])
  })
})
