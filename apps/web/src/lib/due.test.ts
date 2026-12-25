import { expect, it } from 'vitest'
import { addDays, dayOf, isOverdue, timeOf, toInstant } from './due.ts'

it('converts between the Kyiv clock and UTC, in winter and summer', () => {
  expect(toInstant('2026-12-25', '14:30')).toBe('2026-12-25T12:30:00.000Z')
  expect(toInstant('2026-07-01', '00:15')).toBe('2026-06-30T21:15:00.000Z')
  expect(timeOf('2026-06-30T21:15:00.000Z')).toBe('00:15')
  expect(dayOf(new Date('2026-06-30T21:15:00.000Z'))).toBe('2026-07-01')
  expect(addDays('2026-12-31', 1)).toBe('2027-01-01')
})

it('calls a timed task overdue after its moment and an untimed one after its day', () => {
  const now = new Date('2026-12-25T12:00:00Z')
  expect(isOverdue({ dueOn: '2026-12-25', dueAt: '2026-12-25T11:59:00Z' }, now)).toBe(true)
  expect(isOverdue({ dueOn: '2026-12-25', dueAt: null }, now)).toBe(false)
  expect(isOverdue({ dueOn: '2026-12-24', dueAt: null }, now)).toBe(true)
  expect(isOverdue({ dueOn: null, dueAt: null }, now)).toBe(false)
})
