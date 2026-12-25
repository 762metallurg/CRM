import { addDays } from '../../../lib/due.ts'

/** Monday is 0. */
export const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7

export const weekDays = (day: string) => {
  const monday = addDays(day, -weekday(day))
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index))
}

/** Whole weeks, Monday first, that cover the month of this day. */
export function monthDays(day: string) {
  const first = `${day.slice(0, 7)}-01`
  const start = addDays(first, -weekday(first))
  const last = addDays(addMonths(first, 1), -1)
  const end = addDays(last, 6 - weekday(last))
  const days: string[] = []
  for (let date = start; date <= end; date = addDays(date, 1)) days.push(date)
  return days
}

/** The same day of another month, or that month's last day when it is shorter. */
export function addMonths(day: string, count: number) {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number)
  const length = new Date(Date.UTC(year, month + count, 0)).getUTCDate()
  return new Date(Date.UTC(year, month - 1 + count, Math.min(date, length))).toISOString().slice(0, 10)
}

export type Placed<Item> =
  | { item: Item; more?: never; start: number; column: 0 | 1; columns: 1 | 2 }
  | { item?: never; more: number; start: number; column: 1; columns: 2 }

/**
 * Places a day's timed tasks, sorted by start in minutes, each taking `length` minutes on screen. Two that
 * overlap sit side by side; of three or more, the first is shown and the rest are counted beside it.
 */
export function placeDay<Item extends { start: number }>(items: Item[], length = 60): Placed<Item>[] {
  const groups: Item[][] = []
  let end = -1
  for (const item of items) {
    const group = groups.at(-1)
    if (group && item.start < end) group.push(item)
    else groups.push([item])
    end = Math.max(end, item.start + length)
  }
  return groups.flatMap(([first, second, ...rest]): Placed<Item>[] => {
    if (!first) return []
    const left = { item: first, start: first.start, column: 0 as const, columns: second ? (2 as const) : (1 as const) }
    if (!second) return [left]
    const right: Placed<Item> = rest.length
      ? { more: rest.length + 1, start: second.start, column: 1, columns: 2 }
      : { item: second, start: second.start, column: 1, columns: 2 }
    return [left, right]
  })
}
