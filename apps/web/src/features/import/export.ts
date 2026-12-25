import type { TFunction } from 'i18next'
import { queryClient, trpc } from '../../lib/trpc.ts'
import { delimiterFor, downloadCsv, toCsv } from './csv.ts'

export interface ExportFilters {
  q?: string
  sort?: 'name' | 'recent' | 'created'
  ownerIds?: string[]
  activeWithinDays?: number
}

/** Downloads every contact matching the filters. Returns how many there were. */
export async function exportContacts(filters: ExportFilters, locale: string, t: TFunction) {
  const contacts = await queryClient.fetchQuery({
    ...trpc.contacts.export.queryOptions(filters),
    staleTime: 0,
    gcTime: 0,
  })
  if (contacts.length === 0) return 0

  // "2026-12-25 14:30", which spreadsheets recognise as a date.
  const dates = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Kyiv' })
  const header = [
    t('csv.field.name'),
    t('csv.field.company'),
    t('csv.field.email'),
    t('csv.field.phone'),
    t('csv.field.telegram'),
    t('csv.field.owner'),
    t('csv.field.lastActivity'),
    t('csv.field.created'),
  ]
  const rows = contacts.map((c) => [
    c.name,
    c.companyName ?? '',
    c.emails.join('; '),
    c.phones.join('; '),
    c.telegrams.join('; '),
    c.ownerName ?? '',
    dates.format(new Date(c.lastActivityAt)),
    dates.format(new Date(c.createdAt)),
  ])
  const today = dates.format(new Date()).slice(0, 10)
  downloadCsv(`nytka-contacts-${today}.csv`, toCsv([header, ...rows], delimiterFor(locale)))
  return contacts.length
}
