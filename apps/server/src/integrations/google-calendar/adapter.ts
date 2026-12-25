// Calendar API: https://developers.google.com/workspace/calendar/api/v3/reference/events/list
// Not written yet. Use `googleRequest` from `../google/http.ts`, with Zod schemas for every answer.
import type { GoogleConfig } from '../../platform/config.ts'
import type { CalendarAdapter } from '../calendar.ts'
import { GoogleError } from '../google/http.ts'

export function googleCalendarAdapter(_config: GoogleConfig): CalendarAdapter {
  return {
    async list() {
      throw new GoogleError(501, 'not_implemented')
    },
  }
}
