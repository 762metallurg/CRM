import { randomUUID } from 'node:crypto'
import type { ChannelAdapter } from '../channel.ts'

/** Delivers to nobody, successfully. */
export const simulator: ChannelAdapter = {
  send: async () => randomUUID(),
}
