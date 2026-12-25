import { idSchema, noteUpdateSchema, timelineListSchema } from '@nytka/shared'
import { router, workspaceProcedure } from '../../platform/trpc.ts'
import { listTimeline, setNoteDeleted, updateNote } from './service.ts'

// Notes are added through the record that owns them: see contacts.addNote.
export const timelineRouter = router({
  list: workspaceProcedure
    .input(timelineListSchema)
    .query(({ ctx, input }) => listTimeline(ctx.service, input.record, input.cursor ?? null, input.limit)),
  updateNote: workspaceProcedure
    .input(noteUpdateSchema)
    .mutation(({ ctx, input }) => updateNote(ctx.service, input.id, input.body)),
  deleteNote: workspaceProcedure
    .input(idSchema)
    .mutation(({ ctx, input }) => setNoteDeleted(ctx.service, input.id, true, ctx.membership.role === 'owner')),
  restoreNote: workspaceProcedure
    .input(idSchema)
    .mutation(({ ctx, input }) => setNoteDeleted(ctx.service, input.id, false, ctx.membership.role === 'owner')),
})
