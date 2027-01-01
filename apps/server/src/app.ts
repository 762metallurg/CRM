import { existsSync } from 'node:fs'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import fastifyCompress from '@fastify/compress'
import fastifyStatic from '@fastify/static'
import { type FastifyTRPCPluginOptions, fastifyTRPCPlugin } from '@trpc/server/adapters/fastify'
import { fromNodeHeaders } from 'better-auth/node'
import Fastify, { type FastifyRequest } from 'fastify'
import { demoRoutes } from './demo.ts'
import { assistantRoutes } from './modules/assistant/index.ts'
import { createGoogle, type Google, googleRoutes } from './modules/google/index.ts'
import { clientIpHeader, createAuth, ensureMembership } from './modules/identity/index.ts'
import { createMessaging, type Messaging, messagingRoutes } from './modules/messaging/index.ts'
import type { Config } from './platform/config.ts'
import type { Db } from './platform/db.ts'
import { sameOrigin, securityHeaders } from './platform/security.ts'
import { createCallerFactory } from './platform/trpc.ts'
import { type AppRouter, appRouter } from './router.ts'

const defaultWebRoot = fileURLToPath(new URL('../../web/dist', import.meta.url))
/** Auth payloads are a few short fields. */
const authBodyLimit = 16 * 1024

/** Request headers plus the visitor's address, overwriting anything the client sent under that name. */
function withClientIp(request: FastifyRequest, platformHeader?: string) {
  const headers = fromNodeHeaders(request.headers)
  const fromPlatform = platformHeader ? request.headers[platformHeader] : undefined
  headers.set(clientIpHeader, typeof fromPlatform === 'string' ? fromPlatform : request.ip)
  return headers
}

interface AppOptions {
  webRoot?: string
  /** Where log lines go. Standard output when not set. */
  logStream?: { write(line: string): void }
  /** Without it nothing is queued, which is enough for tests that send no messages. */
  messaging?: Messaging
  google?: Google
}

export async function buildApp(db: Db, config: Config, options: AppOptions = {}) {
  const { webRoot = defaultWebRoot, logStream, messaging = createMessaging(config) } = options
  const google = options.google ?? createGoogle(db, config, messaging)
  // Behind the host's proxy the client address is in X-Forwarded-For.
  const app = Fastify({
    // Outside production only errors, so failures show up without request noise.
    logger: {
      level: config.production ? 'info' : 'error',
      ...(logStream && { stream: logStream }),
      serializers: {
        // No query strings: they carry what people search for (names, phones, emails) and Google's
        // authorization code.
        req: (request) => ({
          method: request.method,
          url: request.url.replace(/\?.*/, ''),
          host: request.host,
          remoteAddress: request.ip,
        }),
      },
    },
    trustProxy: (_address, hop) => hop < config.trustProxyHops,
    // A batch of tRPC calls names every procedure in its path, well past the default of 100 characters.
    routerOptions: { maxParamLength: 5000 },
  })
  const auth = createAuth(db, config)

  await securityHeaders(app, config)

  // Has to be registered before the routes it compresses. Compressed request bodies are not accepted.
  await app.register(fastifyCompress, { globalDecompression: false })

  // Liveness only: querying here would keep a sleeping serverless database awake.
  app.get('/health', () => ({ ok: true }))

  // Asked by the sign-in page, before there is a session.
  app.get('/api/sign-in-options', () => ({ google: config.googleSignIn !== null }))

  app.route({
    method: ['GET', 'POST'],
    url: '/api/auth/*',
    bodyLimit: authBodyLimit,
    async handler(request, reply) {
      const response = await auth.handler(
        new Request(new URL(request.url, config.appUrl), {
          method: request.method,
          headers: withClientIp(request, config.clientIpHeader),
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

  demoRoutes(app, { db, config, auth, messaging, google, headersOf: (r) => withClientIp(r, config.clientIpHeader) })

  messagingRoutes(app, db, messaging, async (request) => {
    const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) })
    if (!session) return null
    const { workspaceId } = await ensureMembership(db, session.user)
    return { workspaceId, userId: session.user.id }
  })

  googleRoutes(app, {
    db,
    config,
    google,
    messaging,
    async sessionOf(request) {
      const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) })
      if (!session) return null
      const { workspaceId, role, demo } = await ensureMembership(db, session.user)
      return { userId: session.user.id, workspaceId, role, demo }
    },
  })

  const callerFor = createCallerFactory(appRouter)
  await assistantRoutes(app, {
    db,
    config,
    events: messaging.events,
    async askerOf(request) {
      const session = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) })
      if (!session) return null
      return { user: session.user, membership: await ensureMembership(db, session.user) }
    },
    apiFor: ({ user, membership }) => callerFor({ db, messaging, google, user, membership }),
  })

  // Its own scope, so that the origin check covers exactly the tRPC routes.
  await app.register(async (scope) => {
    scope.addHook('onRequest', sameOrigin(config))
    await scope.register(fastifyTRPCPlugin, {
      prefix: '/trpc',
      trpcOptions: {
        router: appRouter,
        async createContext({ req, res }) {
          const { headers, response: session } = await auth.api.getSession({
            headers: fromNodeHeaders(req.headers),
            returnHeaders: true,
          })
          // Reading a session also extends it, and the browser must get the renewed cookie.
          const cookies = headers.getSetCookie()
          if (cookies.length > 0) res.header('set-cookie', cookies)
          const user = session?.user ?? null
          return { db, messaging, google, user, membership: user ? await ensureMembership(db, user) : null }
        },
        onError({ error, path }) {
          if (error.code === 'INTERNAL_SERVER_ERROR') app.log.error({ err: error, path })
        },
      },
    } satisfies FastifyTRPCPluginOptions<AppRouter>)
  })

  // In production one process serves the built SPA too.
  if (existsSync(webRoot)) {
    const assets = join(webRoot, 'assets') + sep
    await app.register(fastifyStatic, {
      root: webRoot,
      wildcard: false,
      // Vite puts a content hash in every file name under assets/; everything else must be revalidated.
      setHeaders(reply, path) {
        reply.header('cache-control', path.startsWith(assets) ? 'public, max-age=31536000, immutable' : 'no-cache')
      },
    })
    app.setNotFoundHandler((request, reply) => {
      // A missing file must not turn into index.html, or the browser runs HTML as a script.
      const isPage = request.method === 'GET' && !/^\/(api|trpc|assets|webhooks|oauth)\//.test(request.url)
      return isPage ? reply.sendFile('index.html') : reply.status(404).send({ error: 'Not found' })
    })
  }

  return app
}
