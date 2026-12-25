// Gmail API: https://developers.google.com/workspace/gmail/api/reference/rest
// Not written yet. Use `googleRequest` from `../google/http.ts`, with Zod schemas for every answer.
import type { GoogleConfig } from '../../platform/config.ts'
import type { EmailAdapter } from '../email.ts'
import { GoogleError } from '../google/http.ts'

export function gmailAdapter(_config: GoogleConfig): EmailAdapter {
  const missing = async (): Promise<never> => {
    throw new GoogleError(501, 'not_implemented')
  }
  return { find: missing, get: missing, send: missing }
}
