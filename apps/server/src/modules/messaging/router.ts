import {
  connectTelegramSchema,
  conversationContactSchema,
  conversationLinkSchema,
  conversationListSchema,
  idSchema,
  messageListSchema,
  messageSendSchema,
  simulateSchema,
} from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import { router, workspaceProcedure } from '../../platform/trpc.ts'
import { connectTelegram, disconnect, enableSimulator, listAccounts } from './accounts.ts'
import {
  conversationCounts,
  createContactFromChat,
  getConversation,
  listConversations,
  listMessages,
  markRead,
  retryMessage,
  sendMessage,
  setConversationContact,
  simulate,
} from './conversations.ts'

/** Connecting and disconnecting accounts decides where the workspace's messages go. */
const ownerProcedure = workspaceProcedure.use(({ ctx, next }) => {
  if (ctx.membership.role !== 'owner') throw new TRPCError({ code: 'FORBIDDEN' })
  return next()
})

export const integrationsRouter = router({
  list: workspaceProcedure.query(({ ctx }) => listAccounts(ctx.service)),
  connectTelegram: ownerProcedure
    .input(connectTelegramSchema)
    .mutation(({ ctx, input }) => connectTelegram(ctx.service, ctx.messaging, input.token)),
  enableSimulator: ownerProcedure.mutation(({ ctx }) => enableSimulator(ctx.service)),
  disconnect: ownerProcedure
    .input(idSchema)
    .mutation(({ ctx, input }) => disconnect(ctx.service, ctx.messaging, input.id)),
})

export const conversationsRouter = router({
  list: workspaceProcedure
    .input(conversationListSchema)
    .query(({ ctx, input }) => listConversations(ctx.service, input)),
  get: workspaceProcedure.input(idSchema).query(({ ctx, input }) => getConversation(ctx.service, input.id)),
  counts: workspaceProcedure.query(({ ctx }) => conversationCounts(ctx.service)),
  messages: workspaceProcedure.input(messageListSchema).query(({ ctx, input }) => listMessages(ctx.service, input)),
  send: workspaceProcedure
    .input(messageSendSchema)
    .mutation(({ ctx, input }) => sendMessage(ctx.service, ctx.messaging, input.conversationId, input.text)),
  retry: workspaceProcedure
    .input(idSchema)
    .mutation(({ ctx, input }) => retryMessage(ctx.service, ctx.messaging, input.id)),
  markRead: workspaceProcedure
    .input(idSchema)
    .mutation(({ ctx, input }) => markRead(ctx.service, ctx.messaging, input.id)),
  link: workspaceProcedure
    .input(conversationLinkSchema)
    .mutation(({ ctx, input }) =>
      setConversationContact(ctx.service, ctx.messaging, input.conversationId, input.contactId),
    ),
  unlink: workspaceProcedure
    .input(idSchema)
    .mutation(({ ctx, input }) => setConversationContact(ctx.service, ctx.messaging, input.id, null)),
  createContact: workspaceProcedure
    .input(conversationContactSchema)
    .mutation(({ ctx, input }) => createContactFromChat(ctx.service, ctx.messaging, input)),
  simulate: workspaceProcedure
    .input(simulateSchema)
    .mutation(({ ctx, input }) => simulate(ctx.service, ctx.messaging, input)),
})
