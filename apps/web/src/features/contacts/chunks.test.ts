import { expect, it } from 'vitest'
import { inChunks } from './chunks.ts'

const ids = ['a', 'b', 'c', 'd', 'e']

it('reports what was confirmed and what may have been applied', async () => {
  const sent: string[][] = []
  const run = async (chunk: string[]) => {
    if (chunk.includes('c')) throw new Error('offline')
    sent.push(chunk)
  }
  expect(await inChunks(ids, 2, run)).toEqual({ ok: false, done: 2, attempted: ['a', 'b', 'c', 'd'] })
  expect(sent).toEqual([['a', 'b']])
  expect(await inChunks(ids, 2, async () => {})).toEqual({ ok: true, done: 5, attempted: ids })
})
