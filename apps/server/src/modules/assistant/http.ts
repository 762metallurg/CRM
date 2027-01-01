// Asking the assistant. The reply is written as server-sent events while the request is open; closing it stops the
// model.
import { type AssistantEvent, assistantRequestSchema } from '@nytka/shared'
import { TRPCError } from '@trpc/server'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import type { Config } from '../../platform/config.ts'
import type { Db } from '../../platform/db.ts'
import type { Events } from '../../platform/events.ts'
import { sameOrigin } from '../../platform/security.ts'
import type { Membership } from '../identity/index.ts'
import { answer } from './agent.ts'
import { instructions } from './prompt.ts'
import { history, openChat, saveMessages } from './service.ts'
import { type Api, readTools } from './tools.ts'

/** Questions one person may ask in a minute. */
const perMinute = 10
/** How long one reply may take. */
const replyTimeout = 120_000

export interface Asker {
  user: { id: string; name: string; email: string }
  membership: Membership
}

interface Options {
  db: Db
  config: Config
  events: Events
  askerOf(request: FastifyRequest): Promise<Asker | null>
  apiFor(asker: Asker): Api
}

export async function assistantRoutes(app: FastifyInstance, { db, config, events, askerOf, apiFor }: Options) {
  const running = new Map<string, AbortController>()
  const asked = new Map<string, number[]>()
  app.addHook('preClose', async () => {
    for (const controller of running.values()) controller.abort()
  })

  /** Off without a model. A demo copy waits for limits of its own. */
  const offered = (asker: Asker) => config.llm !== null && !asker.membership.demo

  app.get('/api/assistant', async (request, reply) => {
    const asker = await askerOf(request)
    if (!asker) return reply.status(401).send({ error: 'UNAUTHORIZED' })
    return { enabled: offered(asker) }
  })

  await app.register(async (scope) => {
    scope.addHook('onRequest', sameOrigin(config))
    scope.post('/api/assistant/chat', { bodyLimit: 32 * 1024 }, async (request, reply) => {
      const refuse = (status: number, error: string) => reply.status(status).send({ error })
      const asker = await askerOf(request)
      if (!asker) return refuse(401, 'UNAUTHORIZED')
      const llm = config.llm
      if (!llm) return refuse(404, 'OFF')
      if (!offered(asker)) return refuse(403, 'DEMO')
      const input = assistantRequestSchema.safeParse(request.body)
      if (!input.success) return refuse(400, 'BAD_REQUEST')

      const { user, membership } = asker
      if (running.has(user.id)) return refuse(409, 'BUSY')
      const now = Date.now()
      const recent = (asked.get(user.id) ?? []).filter((at) => now - at < 60_000)
      if (recent.length >= perMinute) return refuse(429, 'RATE_LIMITED')
      asked.set(user.id, [...recent, now])

      const stop = new AbortController()
      running.set(user.id, stop)
      // Removing the person from the workspace stops what is being read for them.
      const release = events.hold(membership.workspaceId, user.id, () => stop.abort())
      reply.raw.on('close', () => stop.abort())
      try {
        // Either may have happened while the session was being read, before anything listened.
        if (reply.raw.destroyed || (await askerOf(request))?.membership.id !== membership.id) stop.abort()
        const chats = { db, workspaceId: membership.workspaceId, membershipId: membership.id }
        const { text, open, locale, timeZone } = input.data
        let chatId: string
        try {
          chatId = await openChat(chats, input.data.chatId, text)
        } catch (error) {
          if (error instanceof TRPCError && error.code === 'NOT_FOUND') return refuse(404, 'NOT_FOUND')
          throw error
        }
        await saveMessages(chats, chatId, [{ role: 'user', content: text }])
        const messages = await history(chats, chatId)

        reply.hijack()
        const stream = reply.raw
        stream.writeHead(200, {
          'content-type': 'text/event-stream',
          'cache-control': 'no-cache',
          'x-accel-buffering': 'no',
        })
        const emit = (event: AssistantEvent) => {
          if (!stream.destroyed) stream.write(`data: ${JSON.stringify(event)}\n\n`)
        }
        emit({ type: 'chat', chatId })
        const timeout = AbortSignal.timeout(replyTimeout)
        // Only the kind of a failure: its message and details can hold the prompt.
        const log = (error: unknown) => {
          const { name, statusCode } = (error ?? {}) as { name?: string; statusCode?: number }
          app.log.error({ assistant: { name, statusCode } }, 'assistant failed')
        }
        try {
          await answer({
            llm,
            instructions: instructions({ name: user.name, role: membership.role, locale, timeZone, open }),
            messages,
            tools: readTools(apiFor(asker), timeZone, log),
            signal: AbortSignal.any([stop.signal, timeout]),
            emit,
            save: (produced) => saveMessages(chats, chatId, produced),
          })
          emit({ type: 'done' })
        } catch (error) {
          if (timeout.aborted) emit({ type: 'error', code: 'TIMEOUT' })
          else if (!stop.signal.aborted) {
            log(error)
            emit({ type: 'error', code: 'UNAVAILABLE' })
          }
        }
        stream.end()
      } finally {
        release()
        running.delete(user.id)
      }
    })
  })
}
