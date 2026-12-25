import { TRPCError } from '@trpc/server'
import { z } from 'zod'

// Keyset cursors: the sort value and id of the last row on the page.
const cursorSchema = z.tuple([z.string().regex(/^[^\0]*$/), z.uuid()])
export type Cursor = z.infer<typeof cursorSchema>

export const encodeCursor = (value: string, id: string) =>
  Buffer.from(JSON.stringify([value, id])).toString('base64url')

export function decodeCursor(cursor: string): Cursor {
  try {
    return cursorSchema.parse(JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')))
  } catch {
    throw new TRPCError({ code: 'BAD_REQUEST', message: 'INVALID_CURSOR' })
  }
}
