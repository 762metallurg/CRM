import type { ImportRow } from '@nytka/shared'
import { maxImportChannels } from '@nytka/shared/constants'

export const targets = [
  'skip',
  'name',
  'firstName',
  'middleName',
  'lastName',
  'company',
  'email',
  'phone',
  'telegram',
  'comment',
] as const
export type Target = (typeof targets)[number]

/** These may take several columns; any other field takes one. */
const repeatable = new Set<Target>(['skip', 'email', 'phone', 'comment'])

/** Lower case, one kind of apostrophe, punctuation as spaces. */
const simplify = (header: string) =>
  header
    .toLocaleLowerCase('uk')
    .replace(/[’ʼ‘`´]/g, "'")
    .replace(/[^\p{L}\p{N}']+/gu, ' ')
    .trim()

const exact: [Target, string[]][] = [
  [
    'name',
    [
      'name',
      'full name',
      'fullname',
      'contact',
      'contact name',
      'display name',
      'піб',
      'п і б',
      "повне ім'я",
      "ім'я та прізвище",
      "ім'я прізвище",
      "прізвище та ім'я",
      "прізвище ім'я",
      "прізвище ім'я по батькові",
      'контакт',
      'контактна особа',
      'фио',
      'фіо',
    ],
  ],
  ['firstName', ['first name', 'firstname', 'given name', "ім'я", 'имя']],
  ['middleName', ['middle name', 'patronymic', 'по батькові', 'отчество']],
  ['lastName', ['last name', 'lastname', 'surname', 'family name', 'прізвище', 'фамилия']],
  [
    'company',
    [
      'company',
      'company name',
      'organization',
      'organisation',
      'organization name',
      'account name',
      'компанія',
      'назва компанії',
      'організація',
      'фірма',
      'компания',
    ],
  ],
  ['telegram', ['telegram', 'telegram username', 'телеграм', 'телеграмм', 'нік telegram', 'tg']],
  [
    'comment',
    [
      'comment',
      'comments',
      'note',
      'notes',
      'коментар',
      'коментарі',
      'нотатка',
      'нотатки',
      'примітка',
      'примітки',
      'комментарий',
      'примечание',
      'заметки',
    ],
  ],
]

// Looser, for the many variants: "E-mail 1 - Value", "Робочий телефон", "Phone (mobile)".
const loose: [Target, RegExp][] = [
  ['email', /(^| )(e ?mail|mail|пошта|почта|імейл|емейл)( |$)/],
  ['phone', /(^| )(phone|mobile|tel|телефон|моб|мобільний|мобильный)( |$)/],
]

function guess(header: string): Target {
  const name = simplify(header)
  // Address books add columns that only label the value next to them.
  if (/(^| )(type|label|тип)$/.test(name)) return 'skip'
  const found = exact.find(([, names]) => names.includes(name))?.[0]
  return found ?? loose.find(([, pattern]) => pattern.test(name))?.[0] ?? 'skip'
}

export function detectMapping(headers: string[]): Target[] {
  const taken = new Set<Target>()
  const mapping = headers.map((header) => {
    const target = guess(header)
    if (!repeatable.has(target) && taken.has(target)) return 'skip'
    taken.add(target)
    return target
  })
  // A lone "First name" or "Ім'я" column holds the whole name; next to a surname, "Name" is the first name.
  return mapping.map((target) => {
    if (target === 'firstName' && !taken.has('lastName') && !taken.has('name')) return 'name'
    if (target === 'name' && taken.has('lastName') && !taken.has('firstName')) return 'firstName'
    return target
  })
}

/** Changes one column, freeing the field from the column that had it. */
export const assign = (mapping: Target[], column: number, target: Target): Target[] =>
  mapping.map((current, i) =>
    i === column ? target : current === target && !repeatable.has(target) ? 'skip' : current,
  )

export const hasName = (mapping: Target[]) => mapping.some((t) => ['name', 'firstName', 'lastName'].includes(t))

/** "3,80671E+11": what a spreadsheet makes of a long number. Its comma does not separate two values. */
const scientific = /\d+,\d+E\+\d+/gi

/** Several values in one cell. A number in scientific notation stays whole, to be reported as it is. */
const split = (cell: string) =>
  cell
    .replace(scientific, (number) => number.replace(',', '\0'))
    .split(/:::|[;,\n|]| \/ /)
    .map((value) => value.replace('\0', ','))

// One over the server's limit, so an overlong value is still reported rather than silently cut.
const cap = (value: string) => value.slice(0, 201)

export function toImportRow(cells: string[], mapping: Target[]) {
  const values = (target: Target) => mapping.flatMap((t, i) => (t === target && cells[i] ? [cells[i]] : []))
  const list = (target: Target) =>
    values(target)
      .flatMap(split)
      .map((value) => cap(value.trim()))
      .filter(Boolean)
      .slice(0, maxImportChannels)
  // Google Contacts joins several values of one field with " ::: ".
  const first = (target: Target) => cap(values(target)[0]?.split(':::')[0]?.trim() ?? '')
  const name = first('name') || [first('firstName'), first('middleName'), first('lastName')].filter(Boolean).join(' ')
  return {
    name: cap(name),
    company: first('company'),
    emails: list('email'),
    phones: list('phone'),
    telegram: first('telegram'),
    // Kept as written, line breaks included; one over the server's limit, as above.
    note: values('comment').join('\n').slice(0, 10_001),
  } satisfies ImportRow
}

/** Batches of at most `maxRows`, and small enough in bytes for the server to accept the request. */
export function toBatches<T>(rows: T[], maxRows: number, maxChars = 200_000) {
  const batches: T[][] = []
  let size = 0
  for (const row of rows) {
    const length = JSON.stringify(row).length
    const last = batches.at(-1)
    if (!last || last.length >= maxRows || size + length > maxChars) {
      batches.push([row])
      size = length
    } else {
      last.push(row)
      size += length
    }
  }
  return batches
}
