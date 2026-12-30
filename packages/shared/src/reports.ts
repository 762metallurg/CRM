import { z } from 'zod'
import { currencies } from './constants.ts'
import { uuid } from './records.ts'

export const reportSchema = z.object({
  pipelineId: uuid,
  /** A calendar month as the workspace's clock shows it: "2026-12". */
  month: z.string().regex(/^20\d\d-(0[1-9]|1[0-2])$/),
  /** Which currency money is counted in. Without it, or with one the pipeline has no deals in, the server picks. */
  currency: z.enum(currencies).optional(),
})
