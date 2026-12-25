import { normalizeText } from '@nytka/shared'
import { and, type Column, sql } from 'drizzle-orm'

/** Every word must appear somewhere, so "Коваль Олена" finds "Олена Коваль". */
export function matchesSearch(column: Column, query: string | undefined) {
  const words = normalizeText(query ?? '')
    .split(' ')
    .filter(Boolean)
  if (words.length === 0) return undefined
  return and(
    ...words.map((word) => {
      // A phone typed with brackets or dashes still matches the stored digits.
      const term = /^\+?[\d()-]+$/.test(word) ? word.replace(/[^\d+]/g, '') : word
      return sql`${column} like ${`%${term.replace(/[\\%_]/g, '\\$&')}%`}`
    }),
  )
}
