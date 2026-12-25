import type { Locale } from '@nytka/shared/constants'
import { addDays, dayOf, timeOf } from '../../lib/due.ts'
import { formatShortDay } from '../tasks/format.ts'

const relative = (locale: Locale, value: number, unit: Intl.RelativeTimeFormatUnit) =>
  new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(value, unit)

/** For a row of the list, in as few characters as say it: "now", "12 min", "3 hr", "yesterday", "22 Dec". */
export function listTime(value: string, locale: Locale, now: Date) {
  const date = new Date(value)
  const minutes = Math.floor((now.getTime() - date.getTime()) / 60_000)
  if (minutes < 1) return relative(locale, 0, 'second')
  const day = dayOf(date)
  const today = dayOf(now)
  if (day === today) {
    const [amount, unit] = minutes < 60 ? [minutes, 'minute'] : [Math.floor(minutes / 60), 'hour']
    return new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'short' }).format(amount)
  }
  return day === addDays(today, -1) ? relative(locale, -1, 'day') : formatShortDay(day, today, locale)
}

/** Under a message: "today, 10:02", "yesterday, 17:05", "22 Dec, 09:00". */
export function messageTime(value: string, locale: Locale, now: Date) {
  const day = dayOf(new Date(value))
  const today = dayOf(now)
  const label =
    day === today
      ? relative(locale, 0, 'day')
      : day === addDays(today, -1)
        ? relative(locale, -1, 'day')
        : formatShortDay(day, today, locale)
  return `${label}, ${timeOf(value)}`
}
