import { describe, expect, it } from 'vitest'
import { addMonths, monthDays, placeDay, weekDays } from './dates.ts'

describe('calendar dates', () => {
  it('covers a month in whole weeks from Monday', () => {
    const days = monthDays('2026-12-25')
    expect([days[0], days.at(-1), days.length]).toEqual(['2026-11-30', '2027-01-03', 35])
    expect(weekDays('2026-12-27')[0]).toBe('2026-12-21')
  })

  it('keeps to the end of a shorter month', () => {
    expect(addMonths('2027-01-31', 1)).toBe('2027-02-28')
    expect(addMonths('2027-01-15', -1)).toBe('2026-12-15')
  })

  it('puts two overlapping tasks side by side and counts the rest', () => {
    const at = (...starts: number[]) =>
      placeDay(starts.map((start) => ({ start }))).map((p) => [p.start, p.column, p.columns, p.more ?? 0])
    expect(at(600, 660)).toEqual([
      [600, 0, 1, 0],
      [660, 0, 1, 0],
    ])
    expect(at(600, 630)).toEqual([
      [600, 0, 2, 0],
      [630, 1, 2, 0],
    ])
    expect(at(600, 630, 660, 700)).toEqual([
      [600, 0, 2, 0],
      [630, 1, 2, 3],
    ])
  })
})
