import { emailSendSchema, emailSimulateSchema } from '@nytka/shared'
import { ownerProcedure, router, workspaceProcedure } from '../../platform/trpc.ts'
import { composeEmail, simulateEmail } from './email-compose.ts'

/** Writing a new email to a contact. Replies in a thread go through `conversations.send`. */
export const emailRouter = router({
  send: workspaceProcedure
    .input(emailSendSchema)
    .mutation(({ ctx, input }) => composeEmail(ctx.service, ctx.messaging, input)),
  simulate: ownerProcedure
    .input(emailSimulateSchema)
    .mutation(({ ctx, input }) => simulateEmail(ctx.service, ctx.messaging, input)),
})
