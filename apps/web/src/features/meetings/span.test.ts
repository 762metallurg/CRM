import { describe, expect, it } from 'vitest'
import { isSooner, timeToday } from './span.ts'

// Kyiv is UTC+2 in winter.
const timed = (startsAt: string, endsAt: string) => ({ startsAt, endsAt, allDay: false })

describe('timeToday', () => {
  const today = '2026-12-26'
  it('gives the hours of a meeting that starts today', () => {
    expect(timeToday(timed('2026-12-26T08:00:00Z', '2026-12-26T09:30:00Z'), today)).toEqual({
      key: 'range',
      from: '10:00',
      to: '11:30',
    })
  })

  it('says until when one begun earlier runs, if it ends today', () => {
    expect(timeToday(timed('2026-12-25T20:00:00Z', '2026-12-25T23:00:00Z'), today)).toEqual({
      key: 'until',
      to: '01:00',
    })
  })

  it('calls it all day when it fills the day', () => {
    for (const end of ['2026-12-26T22:00:00Z', '2026-12-27T10:00:00Z']) {
      expect(timeToday(timed('2026-12-25T10:00:00Z', end), today)).toEqual({ key: 'allDay' })
    }
  })
})

describe('isSooner', () => {
  const meeting = timed('2026-12-26T08:00:00Z', '2026-12-26T09:00:00Z')
  it('compares by day, then by time, a date-only task first', () => {
    expect(isSooner(meeting, { dueOn: null, dueAt: null })).toBe(true)
    expect(isSooner(meeting, { dueOn: '2026-12-27', dueAt: null })).toBe(true)
    expect(isSooner(meeting, { dueOn: '2026-12-26', dueAt: null })).toBe(false)
    expect(isSooner(meeting, { dueOn: '2026-12-26', dueAt: '2026-12-26T07:00:00Z' })).toBe(false)
    expect(isSooner(meeting, { dueOn: '2026-12-26', dueAt: '2026-12-26T12:00:00Z' })).toBe(true)
  })
})
