import type { inferOutput } from '@trpc/tanstack-react-query'
import type { TFunction } from 'i18next'
import type { trpc } from '../../lib/trpc.ts'
import type { Table } from './table.ts'

export type ExportedContact = inferOutput<typeof trpc.contacts.export>[number]

/** The column names are the ones import recognises, so a CSV export can be imported as it is. */
export const contactsTable = (contacts: ExportedContact[], t: TFunction): Table => ({
  title: t('nav.contacts'),
  headers: [
    t('csv.field.name'),
    t('csv.field.company'),
    t('csv.field.email'),
    t('csv.field.phone'),
    t('csv.field.telegram'),
    t('csv.field.owner'),
    t('csv.field.lastActivity'),
    t('csv.field.created'),
  ],
  rows: contacts.map((c) => [
    c.name,
    c.companyName ?? '',
    c.emails.join('; '),
    c.phones.join('; '),
    c.telegrams.join('; '),
    c.ownerName ?? '',
    new Date(c.lastActivityAt),
    new Date(c.createdAt),
  ]),
})

/** For programs rather than people: the same keys in every language, lists kept as lists, times in UTC. */
export const contactsJson = (contacts: ExportedContact[]) =>
  JSON.stringify(
    contacts.map((c) => ({
      name: c.name,
      company: c.companyName,
      emails: c.emails,
      phones: c.phones,
      telegrams: c.telegrams,
      owner: c.ownerName,
      lastActivityAt: c.lastActivityAt,
      createdAt: c.createdAt,
    })),
    null,
    2,
  )
