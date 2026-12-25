import { normalizeText, searchForms } from '@nytka/shared'
import { and, type Column, or, sql } from 'drizzle-orm'

/** Every word must appear somewhere, so "Коваль Олена" finds "Олена Коваль". */
export function matchesSearch(column: Column, query: string | undefined) {
  const words = normalizeText(query ?? '')
    .split(' ')
    .map(searchForms)
    .filter((forms) => forms.length > 0)
  if (words.length === 0) return undefined
  return and(
    ...words.map((forms) => or(...forms.map((form) => sql`${column} like ${`%${form.replace(/[\\%_]/g, '\\$&')}%`}`))),
  )
}
