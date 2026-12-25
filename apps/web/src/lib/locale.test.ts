import { expect, it } from 'vitest'
import { preferredLocale } from './locale.ts'

it.each([
  [['en-US', 'uk'], 'en'],
  [['uk-UA', 'en'], 'uk'],
  [['de-DE', 'uk', 'en'], 'uk'],
  [['de-DE'], 'en'],
  [[], 'en'],
] as const)('picks from %j: %s', (languages, expected) => {
  expect(preferredLocale(languages)).toBe(expected)
})
