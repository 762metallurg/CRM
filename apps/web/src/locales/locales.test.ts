import { locales } from '@nytka/shared/constants'
import { expect, it } from 'vitest'
import { en } from './en.ts'
import { uk } from './uk.ts'

const dictionaries = { en, uk }

const flatten = (node: object, prefix = ''): string[] =>
  Object.entries(node).flatMap(([key, value]) =>
    typeof value === 'string' ? [prefix + key] : flatten(value, `${prefix}${key}.`),
  )

const pluralSuffix = /_(zero|one|two|few|many|other)$/
const baseKeys = (node: object) => new Set(flatten(node).map((k) => k.replace(pluralSuffix, '')))

it('has the same keys in every language', () => {
  expect(baseKeys(uk)).toEqual(baseKeys(en))
})

it.each(locales)('%s provides every plural form its grammar needs', (locale) => {
  const keys = flatten(dictionaries[locale])
  const plurals = new Set(keys.filter((k) => pluralSuffix.test(k)).map((k) => k.replace(pluralSuffix, '')))
  const forms = new Intl.PluralRules(locale).resolvedOptions().pluralCategories
  for (const key of plurals) {
    for (const form of forms) expect(keys).toContain(`${key}_${form}`)
  }
})
