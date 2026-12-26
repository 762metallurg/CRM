import { meetingListSchema, meetingUpcomingSchema } from '@nytka/shared'
import { router, workspaceProcedure } from '../../platform/trpc.ts'
import { listMeetings, upcomingMeetings } from './queries.ts'

/** Meetings are read-only here: they are changed in the calendar they come from. */
export const calendarRouter = router({
  list: workspaceProcedure.input(meetingListSchema).query(({ ctx, input }) => listMeetings(ctx.service, input)),
  upcoming: workspaceProcedure
    .input(meetingUpcomingSchema)
    .query(({ ctx, input }) => upcomingMeetings(ctx.service, input.contactId)),
})
