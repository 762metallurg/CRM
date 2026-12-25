import { expect, it } from 'vitest'
import { formatMoney, moneyInput, parseMoney } from './money.ts'

it('reads typed amounts into minor units', () => {
  expect(['48 000,50', '48000.5', '0', '12'].map(parseMoney)).toEqual([4_800_050, 4_800_050, 0, 1200])
  expect(['', '-1', '1,234.5', '1.234', 'abc'].map(parseMoney)).toEqual([null, null, null, null, null])
})

it('shows kopiykas only when there are any', () => {
  expect(formatMoney(4_800_000, 'UAH', 'uk')).toMatch(/^48\s000\s₴$/)
  expect(formatMoney(150, 'USD', 'en')).toBe('$1.50')
})

it.each(['uk', 'en'] as const)('fills the %s editor with text it can read back', (locale) => {
  for (const amount of [0, 4_800_000, 4_800_050, 123_456_789])
    expect(parseMoney(moneyInput(amount, locale))).toBe(amount)
})
