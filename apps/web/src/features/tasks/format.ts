import type { Locale } from '@nytka/shared/constants'

/** A calendar day ("2026-12-25") in words. It is a date without a zone, so it is read and written as UTC. */
export const formatDay = (day: string, locale: Locale, options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat(locale, { ...options, timeZone: 'UTC' }).format(new Date(`${day}T00:00:00Z`))

/** "29 Dec", with the year only when it is not this one. */
export const formatShortDay = (day: string, today: string, locale: Locale) =>
  formatDay(day, locale, {
    day: 'numeric',
    month: 'short',
    year: day.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric',
  })

/** "Friday, 25 December" */
export const formatLongDay = (day: string, locale: Locale) => {
  const text = formatDay(day, locale, { weekday: 'long', day: 'numeric', month: 'long' })
  return text.charAt(0).toLocaleUpperCase(locale) + text.slice(1)
}

export const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000)

export const initials = (name: string) =>
  name
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => [...word][0] ?? '')
    .join('')
    .toLocaleUpperCase()
