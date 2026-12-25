import { type Locale, locales } from '@nytka/shared/constants'

export const isLocale = (value: unknown): value is Locale => locales.includes(value as Locale)

/** The first language we have, in the order the browser prefers them. */
export const preferredLocale = (languages: readonly string[]): Locale =>
  languages.map((language) => language.split('-')[0]?.toLowerCase()).find(isLocale) ?? 'en'
