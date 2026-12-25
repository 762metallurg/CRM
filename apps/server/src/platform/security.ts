import fastifyHelmet from '@fastify/helmet'
import type { FastifyInstance, onRequestAsyncHookHandler } from 'fastify'
import type { Config } from './config.ts'

/** Browser features the app never asks for. */
const permissionsPolicy = 'camera=(), geolocation=(), microphone=(), payment=(), usb=()'

/**
 * Response headers for every route. No CORS headers are sent: the SPA and the API share one origin.
 * Has to be registered before the routes it covers.
 */
export async function securityHeaders(app: FastifyInstance, config: Config) {
  await app.register(fastifyHelmet, {
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        // Toasts and dialog scroll locking add <style> elements at run time.
        styleSrc: ["'self'", "'unsafe-inline'"],
        // The favicon and the smallest font files are inlined as data: URLs.
        imgSrc: ["'self'", 'data:'],
        fontSrc: ["'self'", 'data:'],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
    frameguard: { action: 'deny' },
    // Not "no-referrer", under which some requests carry "Origin: null" and would be refused.
    referrerPolicy: { policy: 'same-origin' },
    // Local and test servers speak plain HTTP.
    hsts: config.production ? { maxAge: 365 * 24 * 60 * 60, includeSubDomains: false } : false,
  })
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('permissions-policy', permissionsPolicy)
  })
}

/**
 * Refuses a state-changing request that another site made the browser send, cookies included. Browsers put
 * an Origin on every such request, so a missing one is refused too. Webhooks must not use this: they have no
 * origin and verify a signature or secret instead.
 */
export function sameOrigin(config: Config): onRequestAsyncHookHandler {
  const origin = new URL(config.appUrl).origin
  return async (request, reply) => {
    if (request.method === 'GET' || request.method === 'HEAD') return
    if (request.headers.origin !== origin) return reply.status(403).send({ error: 'Forbidden origin' })
  }
}
