import { describe, expect, it } from 'vitest'
import { delimiterFor, toCsv } from '../../lib/csv-write.ts'
import { assign, detectMapping, toBatches, toImportRow } from './mapping.ts'
import { parseSheet } from './parse.ts'

const utf8 = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer

/** Just enough of Windows-1251 for Cyrillic test text. */
const windows1251 = (text: string) =>
  new Uint8Array(
    [...text].map((char) => {
      const code = char.charCodeAt(0)
      if (code < 128) return code
      if (code >= 0x410 && code <= 0x44f) return code - 0x350
      const other: Record<string, number> = { і: 0xb3, І: 0xb2, ї: 0xbf, є: 0xba, ґ: 0xb4 }
      return other[char] ?? 63
    }),
  ).buffer

describe('parseSheet', () => {
  const csv = 'Прізвище;Ім\'я;Телефон\r\nКоваль;Олена;"067 1, 2"\r\n\r\nМельник;Тарас;\r\n'
  const expected = {
    headers: ['Прізвище', "Ім'я", 'Телефон'],
    rows: [
      { line: 2, cells: ['Коваль', 'Олена', '067 1, 2'] },
      { line: 4, cells: ['Мельник', 'Тарас', ''] },
    ],
  }

  it('reads UTF-8 with and without a byte order mark, and Windows-1251', () => {
    expect(parseSheet(utf8(csv))).toEqual(expected)
    expect(parseSheet(utf8(`\uFEFF${csv}`))).toEqual(expected)
    expect(parseSheet(windows1251(csv))).toEqual(expected)
  })

  it('refuses a workbook or other binary file', () => {
    expect(() => parseSheet(utf8('PK\u0003\u0004[Content_Types].xml'))).toThrow()
    expect(() => parseSheet(utf8('a\u0000b'))).toThrow()
  })

  it('follows an Excel sep= line and tabs', () => {
    expect(parseSheet(utf8('sep=;\nA;B\n1;2')).rows).toEqual([{ line: 3, cells: ['1', '2'] }])
    expect(parseSheet(utf8('Name\tPhone, mobile\nx\t1')).headers).toEqual(['Name', 'Phone, mobile'])
  })
})

describe('detectMapping', () => {
  it('knows English and Ukrainian headers', () => {
    expect(detectMapping(['Full Name', 'Company', 'E-mail', 'Phone', 'Telegram', 'Owner'])).toEqual([
      'name',
      'company',
      'email',
      'phone',
      'telegram',
      'skip',
    ])
    expect(detectMapping(['ПІБ', 'Компанія', 'Електронна пошта', 'Робочий телефон', 'Моб. телефон'])).toEqual([
      'name',
      'company',
      'email',
      'phone',
      'phone',
    ])
    expect(detectMapping(['Прізвище', 'Імʼя', 'По батькові'])).toEqual(['lastName', 'firstName', 'middleName'])
    expect(detectMapping(['Name', 'Surname'])).toEqual(['firstName', 'lastName'])
    expect(detectMapping(['Ім’я', 'E-mail 1 - Type', 'E-mail 1 - Value'])).toEqual(['name', 'skip', 'email'])
  })

  it('gives a single field to one column', () => {
    expect(detectMapping(['Company', 'Organization'])).toEqual(['company', 'skip'])
    expect(assign(['name', 'skip', 'email'], 1, 'name')).toEqual(['skip', 'name', 'email'])
    expect(assign(['email', 'skip'], 1, 'email')).toEqual(['email', 'email'])
  })
})

it('builds a row from mapped cells', () => {
  expect(
    toImportRow(
      ['Коваль', 'Олена', 'a@x.ua; b@x.ua', '067 / 050', '+1'],
      ['lastName', 'firstName', 'email', 'phone', 'phone'],
    ),
  ).toEqual({
    name: 'Олена Коваль',
    company: '',
    emails: ['a@x.ua', 'b@x.ua'],
    phones: ['067', '050', '+1'],
    telegram: '',
    note: '',
  })
})

it('takes comment columns as one note, however long', () => {
  expect(detectMapping(['Name', 'Коментар', 'Notes'])).toEqual(['name', 'comment', 'comment'])
  const long = 'а'.repeat(500)
  expect(toImportRow(['A', long, 'b; c'], ['name', 'comment', 'comment']).note).toBe(`${long}\nb; c`)
})

it('splits the values Google Contacts joins with " ::: "', () => {
  expect(
    toImportRow(
      ['Олена', 'Явір ::: Обрій', 'a@x.ua ::: b@x.ua', '+380 67 111 ::: 050 222'],
      ['name', 'company', 'email', 'phone'],
    ),
  ).toMatchObject({ company: 'Явір', emails: ['a@x.ua', 'b@x.ua'], phones: ['+380 67 111', '050 222'] })
})

it('splits batches by count and size', () => {
  expect(toBatches([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]])
  expect(toBatches(['aaaa', 'bbbb', 'cccc'], 500, 13)).toEqual([['aaaa', 'bbbb'], ['cccc']])
})

describe('toCsv', () => {
  it('quotes cells, disarms formulas and survives being read back', () => {
    const rows = [
      ['Name', 'Phone'],
      ['=HYPERLINK("x")', '+380 67; 1'],
      ['@a', '-2'],
      ['a"b\nc', 'звичайний'],
    ]
    const text = toCsv(rows, ';')
    expect(text.startsWith('\uFEFF"Name";"Phone"\r\n"\t=HYPERLINK(""x"")";"\t+380 67; 1"\r\n"\t@a";"\t-2"')).toBe(true)
    // Parsing trims the guard again, so an export can be imported as it is.
    expect(parseSheet(utf8(text)).rows.map((r) => r.cells)).toEqual(rows.slice(1))
  })

  it('uses the separator Excel expects in each language', () => {
    expect([delimiterFor('uk'), delimiterFor('en')]).toEqual([';', ','])
  })
})
