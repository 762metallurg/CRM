import { describe, expect, it } from 'vitest'
import { mentioned } from './mentions.ts'

const search = {
  tool: 'search',
  value: {
    contacts: [{ id: 'c1', name: 'Ірина Коваль', companyName: 'Явір' }],
    companies: [{ id: 'o1', name: 'Явір' }],
    deals: [{ id: 'd1', title: 'Сайт для Явора' }],
    notes: [{ id: 'n1', record: { dealId: 'd2' }, name: 'Склад', snippet: 'x' }],
  },
}

describe('mentioned', () => {
  it('finds records the answer names, in the order it names them, inflected or not', () => {
    expect(mentioned('Угода «Склад» чекає. Напишіть Ірині Ковалю.', [search])).toEqual([
      { record: { dealId: 'd2' }, name: 'Склад' },
      { record: { contactId: 'c1' }, name: 'Ірина Коваль' },
    ])
  })

  it('reads the items of a list and what they refer to', () => {
    const tasks = {
      tool: 'list_tasks',
      value: { items: [{ id: 't1', title: 'Call', dealId: 'd1', dealTitle: 'Big' }] },
    }
    const deals = { tool: 'list_deals', value: { items: [{ id: 'd3', title: 'Audit' }] } }
    expect(mentioned('Big and Audit; call', [tasks, deals])).toEqual([
      { record: { dealId: 'd1' }, name: 'Big' },
      { record: { dealId: 'd3' }, name: 'Audit' },
    ])
  })

  it('offers nothing the answer does not name, and nothing the tools did not return', () => {
    expect(mentioned('Нічого не знайдено.', [search])).toEqual([])
    expect(mentioned('Ірина Коваль', [])).toEqual([])
  })
})
