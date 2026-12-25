import { normalizeText } from '@nytka/shared'

/** Shorter terms match nearly everything, and trigrams cannot help with them. */
export const minTermLength = 2
const maxWords = 6

const phoneLike = /^\+?[\d\s()-]+$/
const phoneDigits = (value: string) => value.replace(/[^\d+]/g, '')

/** The words of a query, in the same shape as the stored search keys. */
export function searchWords(query: string) {
  const term = normalizeText(query)
  if (term.length < minTermLength) return []
  // A phone typed with spaces or brackets is one number, not several words.
  if (phoneLike.test(term)) return [phoneDigits(term)].filter(Boolean)
  return term
    .split(' ')
    .map((word) => (phoneLike.test(word) ? phoneDigits(word) : word.replace(/^@/, '')))
    .filter(Boolean)
    .slice(0, maxWords)
}

export const likeContains = (word: string) => `%${word.replace(/[\\%_]/g, '\\$&')}%`

/** Typos are forgiven in names only: a number or address that is nearly right belongs to someone else. */
export const allowsTypos = (word: string) => /^[\p{L}'-]{4,}$/u.test(word)

const snippetLength = 90

/** The part of a note around the first word found in it. */
export function snippet(body: string, words: string[]) {
  const text = body.replace(/\s+/g, ' ').trim()
  const comparable = normalizeText(text)
  const found = words.map((word) => comparable.indexOf(word)).filter((at) => at >= 0)
  const start = Math.max(0, Math.min(...found, text.length) - snippetLength / 3)
  const end = start + snippetLength
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`
}
