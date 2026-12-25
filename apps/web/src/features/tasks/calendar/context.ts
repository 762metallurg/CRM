import { createContext, useContext } from 'react'
import type { Task, TaskPreset } from '../data.ts'

/** What can be done with a task anywhere in the calendar. */
export interface CalendarActions {
  today: string
  shortcuts: boolean
  edit: (task: Task) => void
  add: (preset: TaskPreset) => void
  toggle: (task: Task) => void
  remove: (task: Task) => void
  /** From the menu or the keyboard: the focus goes with the task. */
  move: (task: Task, day: string) => void
  pickDay: (task: Task) => void
  openDay: (day: string) => void
}

const Context = createContext<CalendarActions | null>(null)
export const CalendarProvider = Context.Provider

export function useCalendar() {
  const value = useContext(Context)
  if (!value) throw new Error('no calendar around this task')
  return value
}
