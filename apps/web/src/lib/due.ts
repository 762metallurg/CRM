// A task is due on a calendar day, and optionally at a time of it, both as the workspace's clock shows them.
import { timeZone } from '@nytka/shared/constants'

export { timeZone }

const parts = (date: Date) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  )

/** "2026-12-25" */
export function dayOf(date: Date = new Date()) {
  const p = parts(date)
  return `${p.year}-${p.month}-${p.day}`
}

/** "14:30" */
export function timeOf(value: string | Date) {
  const p = parts(new Date(value))
  return `${p.hour}:${p.minute}`
}

export function addDays(day: string, count: number) {
  const date = new Date(`${day}T00:00:00Z`)
  date.setUTCDate(date.getUTCDate() + count)
  return date.toISOString().slice(0, 10)
}

/** The moment, as an ISO string in UTC, when the workspace's clock shows this day and time. */
export function toInstant(day: string, time: string) {
  const wanted = Date.parse(`${day}T${time}:00Z`)
  // The offset at a guess that is at most a few hours off; a second round settles days when the clocks change.
  let instant = wanted
  for (let round = 0; round < 2; round++) {
    const p = parts(new Date(instant))
    instant += wanted - Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`)
  }
  return new Date(instant).toISOString()
}

export const isOverdue = (due: { dueOn: string | null; dueAt: string | null }, now: Date = new Date()) =>
  due.dueAt ? new Date(due.dueAt) < now : due.dueOn !== null && due.dueOn < dayOf(now)
