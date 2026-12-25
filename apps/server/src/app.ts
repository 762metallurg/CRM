import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import fastifyStatic from '@fastify/static'
import { type FastifyTRPCPluginOptions, fastifyTRPCPlugin } from '@trpc/server/adapters/fastify'
import { fromNodeHeaders } from 'better-auth/node'
import Fastify, { type FastifyRequest } from 'fastify'
import { clientIpHeader, createAuth, ensureMembership } from './modules/identity/index.ts'
import type { Config } from './platform/config.ts'
import type { Db } from './platform/db.ts'
import { type AppRouter, appRouter } from './router.ts'

const webRoot = fileURLToPath(new URL('../../web/dist', import.meta.url))

/** Request headers plus the address Fastify resolved, overwriting anything the client sent under that name. */
function withClientIp(request: FastifyRequest) {
  const headers = fromNodeHeaders(request.headers)
  headers.set(clientIpHeader, request.ip)
  return headers
}

export async function buildApp(db: Db, config: Config) {
  // Behind the host's proxy the client address is in X-Forwarded-For.
  const app = Fastify({ logger: config.production, trustProxy: (_address, hop) => hop < config.trustProxyHops })
  const auth = createAuth(db, config)

  // Liveness only: querying here would keep a sleeping serverless database awake.
  app.get('/health', () => ({ ok: true }))

  app.route({
    method: ['GET', 'POST'],
    url: '/api/auth/*',
    async handler(request, reply) {
      const response = await auth.handler(
        new Request(new URL(request.url, config.appUrl), {
          method: request.method,
          headers: withClientIp(request),
          body: request.body ? JSON.stringify(request.body) : undefined,
        }),
      )
      reply.status(response.status)
      // Set-Cookie may repeat, so it cannot go through the generic header loop.
      for (const [key, value] of response.headers) {
        if (key !== 'set-cookie') reply.header(key, value)
      }
      const cookies = response.headers.getSetCookie()
      if (cookies.length > 0) reply.header('set-cookie', cookies)
      return reply.send(response.body ? await response.text() : null)
    },
  })

  await app.register(fastifyTRPCPlugin, {
    prefix: '/trpc',
    trpcOptions: {
      router: appRouter,
      async createContext({ req }) {
        const session = await auth.api.getSession({ headers: fromNodeHeaders(req.headers) })
        const user = session?.user ?? null
        return { db, user, membership: user ? await ensureMembership(db, user) : null }
      },
      onError({ error, path }) {
        if (error.code === 'INTERNAL_SERVER_ERROR') app.log.error({ err: error, path })
      },
    },
  } satisfies FastifyTRPCPluginOptions<AppRouter>)

  // In production one process serves the built SPA too.
  if (existsSync(webRoot)) {
    await app.register(fastifyStatic, { root: webRoot, wildcard: false })
    app.setNotFoundHandler((request, reply) => {
      const isPage = request.method === 'GET' && !/^\/(api|trpc)\//.test(request.url)
      return isPage ? reply.sendFile('index.html') : reply.status(404).send({ error: 'Not found' })
    })
  }

  return app
}
