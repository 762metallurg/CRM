import { assistantChatListSchema, assistantMessageListSchema } from '@nytka/shared'
import { router, workspaceProcedure } from '../../platform/trpc.ts'
import { type ChatContext, listChatMessages, listChats } from './service.ts'

const chats = (ctx: { db: ChatContext['db']; membership: { id: string; workspaceId: string } }): ChatContext => ({
  db: ctx.db,
  workspaceId: ctx.membership.workspaceId,
  membershipId: ctx.membership.id,
})

/** Reading earlier chats. Asking is a route of its own, as its answer is a stream: see `http.ts`. */
export const assistantRouter = router({
  chats: workspaceProcedure.input(assistantChatListSchema).query(({ ctx, input }) => listChats(chats(ctx), input)),
  messages: workspaceProcedure
    .input(assistantMessageListSchema)
    .query(({ ctx, input }) => listChatMessages(chats(ctx), input.chatId)),
})
