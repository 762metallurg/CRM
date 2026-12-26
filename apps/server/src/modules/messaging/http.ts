// The two routes that are not tRPC: what Telegram calls, and the stream that tells browsers to look again.
import { and, eq, isNull } from 'drizzle-orm'
import type { FastifyInstance, FastifyRequest } from 'fastify'
import { parseUpdate } from '../../integrations/telegram/adapter.ts'
import { sameSecret } from '../../platform/crypto.ts'
import type { Db } from '../../platform/db.ts'
import { receive } from './inbound.ts'
import type { Messaging } from './runtime.ts'
import { integrationAccount } from './schema.ts'

const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const heartbeat = 25_000
/** A browser reconnects by itself, which checks the session again. */
const streamLifetime = 30 * 60_000

export function messagingRoutes(
  app: FastifyInstance,
  db: Db,
  messaging: Messaging,
  memberOf: (request: FastifyRequest) => Promise<{ workspaceId: string; userId: string } | null>,
) {
  // No origin check: Telegram is not a browser. The secret it was given at setup proves who is calling.
  app.post<{ Params: { id: string } }>('/webhooks/telegram/:id', { bodyLimit: 256 * 1024 }, async (request, reply) => {
    const { id } = request.params
    const [account] = uuidPattern.test(id)
      ? await db
          .select()
          .from(integrationAccount)
          .where(
            and(
              eq(integrationAccount.id, id),
              eq(integrationAccount.provider, 'telegram'),
              isNull(integrationAccount.disconnectedAt),
            ),
          )
      : []
    const secret = request.headers['x-telegram-bot-api-secret-token']
    if (!account || !sameSecret(secret, account.webhookSecret)) return reply.status(401).send({ error: 'Unauthorized' })
    // A failure here answers 500, so Telegram delivers again; a message already saved is skipped.
    await receive(db, messaging, account, parseUpdate(request.body).messages)
    return { ok: true }
  })

  const streams = new Set<() => void>()
  app.addHook('preClose', async () => {
    for (const end of streams) end()
  })

  app.get('/events', async (request, reply) => {
    const member = await memberOf(request)
    if (!member) return reply.status(401).send({ error: 'Unauthorized' })
    const { workspaceId, userId } = member
    reply.hijack()
    const stream = reply.raw
    stream.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache',
      // Proxies must pass each event on as it is written.
      'x-accel-buffering': 'no',
    })
    stream.write('retry: 3000\n\n')
    const unsubscribe = messaging.events.subscribe(workspaceId, (event) =>
      stream.write(`data: ${JSON.stringify(event)}\n\n`),
    )
    const beat = setInterval(() => stream.write(': beat\n\n'), heartbeat)
    const life = setTimeout(() => end(), streamLifetime)
    let release = () => {}
    const end = () => {
      release()
      clearInterval(beat)
      clearTimeout(life)
      unsubscribe()
      streams.delete(end)
      stream.end()
    }
    streams.add(end)
    release = messaging.events.hold(workspaceId, userId, end)
    stream.on('close', end)
    // The browser may have left while the session was being checked, before anything listened.
    if (stream.destroyed || request.raw.socket.destroyed) return end()
    // Nor may they have been removed in that time.
    const still = await memberOf(request).catch(() => null)
    if (still?.workspaceId !== workspaceId) end()
  })
}
