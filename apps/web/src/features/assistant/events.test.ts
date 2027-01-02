import { describe, expect, it } from 'vitest'
import { readEvents } from './events.ts'

const inPieces = (bytes: Uint8Array, size: number) =>
  new ReadableStream<Uint8Array>({
    start(controller) {
      for (let at = 0; at < bytes.length; at += size) controller.enqueue(bytes.slice(at, at + size))
      controller.close()
    },
  })

describe('readEvents', () => {
  it('puts events back together however the bytes are cut, Cyrillic included', async () => {
    const sent = [{ type: 'text', delta: 'Привіт\n\nсвіте' }, { type: 'done' }]
    const bytes = new TextEncoder().encode(sent.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''))
    for (const size of [1, 3, 7, bytes.length]) {
      const got = []
      for await (const event of readEvents(inPieces(bytes, size))) got.push(event)
      expect(got).toEqual(sent)
    }
  })
})
