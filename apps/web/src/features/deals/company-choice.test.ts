import { expect, it } from 'vitest'
import { companyChoice } from './company-choice.ts'

const known = { id: 'c1', name: 'Явір' }

it('keeps a cleared company cleared, and leaves an untouched empty field to the server', () => {
  expect(companyChoice('Явір', false, known)).toEqual({ companyId: 'c1' })
  expect(companyChoice(' Дуб ', true, known)).toEqual({ companyName: 'Дуб' })
  expect(companyChoice('', true, known)).toEqual({ companyId: null })
  expect(companyChoice('  ', true)).toEqual({ companyId: null })
  expect(companyChoice('', false)).toEqual({})
})
