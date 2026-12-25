import type { Locale } from '@nytka/shared'

const timeZone = 'Europe/Kyiv'

const units: [Intl.RelativeTimeFormatUnit, number][] = [
  ['minute', 60],
  ['hour', 3600],
  ['day', 86_400],
]

/** "12 minutes ago", "yesterday", and a date once it is more than a week old. */
export function formatWhen(value: string | Date, locale: Locale, now = new Date()) {
  const date = new Date(value)
  const seconds = (date.getTime() - now.getTime()) / 1000
  const age = Math.abs(seconds)
  if (age > 7 * 86_400) {
    const year = date.getFullYear() === now.getFullYear() ? undefined : 'numeric'
    return new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year, timeZone }).format(date)
  }
  const [unit, size]: [Intl.RelativeTimeFormatUnit, number] = [...units].reverse().find(([, s]) => age >= s) ?? [
    'minute',
    60,
  ]
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(Math.round(seconds / size), unit)
}
