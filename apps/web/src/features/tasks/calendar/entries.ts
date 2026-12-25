import { timeOf } from '../../../lib/due.ts'
import type { DayMeeting } from '../../meetings/data.ts'
import type { Task } from '../data.ts'

/** A task or a meeting on one day of the calendar. */
export type Entry = { key: string; time: string | null } & (
  | { task: Task; meeting?: never }
  | { meeting: DayMeeting['meeting']; task?: never }
)

/** Both kinds together: what has no time first, then by the clock. */
export function dayEntries(tasks: Task[] = [], meetings: DayMeeting[] = []): Entry[] {
  return [
    ...meetings.map(({ meeting, time }): Entry => ({ key: meeting.id, time, meeting })),
    ...tasks.map((task): Entry => ({ key: task.id, time: task.dueAt ? timeOf(task.dueAt) : null, task })),
  ].sort((a, b) => (a.time ?? '').localeCompare(b.time ?? ''))
}

export type Days<Value> = Map<string, Value[]>
