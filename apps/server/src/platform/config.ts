import { z } from 'zod'

const devSecret = 'nytka-development-secret-do-not-use-in-production'

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().default(3000),
    DATABASE_URL: z.string().default('postgres://nytka:nytka_dev@localhost:5432/nytka'),
    APP_URL: z.url().optional(),
    // Set by Render, so a first deploy there needs no APP_URL.
    RENDER_EXTERNAL_URL: z.url().optional(),
    // Proxies in front of the app. Too high lets clients fake their address and dodge rate limits.
    TRUST_PROXY_HOPS: z.coerce.number().int().min(0).default(1),
    BETTER_AUTH_SECRET: z.string().min(32).optional(),
    // Seals the tokens of connected accounts. Without it they are sealed with a key derived from the auth secret.
    ENCRYPTION_KEY: z.string().min(32).optional(),
    // Tests point this at a stand-in.
    TELEGRAM_API_URL: z.url().default('https://api.telegram.org'),
    // A header the platform sets to the visitor's address. Only safe when clients cannot reach the app around it.
    CLIENT_IP_HEADER: z.string().toLowerCase().optional(),
  })
  .transform((env, ctx) => {
    const production = env.NODE_ENV === 'production'
    if (production && !env.BETTER_AUTH_SECRET) {
      ctx.addIssue({ code: 'custom', message: 'BETTER_AUTH_SECRET is required in production' })
    }
    const publicUrl = env.APP_URL ?? env.RENDER_EXTERNAL_URL
    if (production && !publicUrl) {
      ctx.addIssue({ code: 'custom', message: 'APP_URL is required in production' })
    }
    const appUrl = publicUrl ?? 'http://localhost:5173'
    return {
      production,
      port: env.PORT,
      databaseUrl: env.DATABASE_URL,
      appUrl,
      trustProxyHops: production ? env.TRUST_PROXY_HOPS : 0,
      // Render serves everything through Cloudflare, whose proxies make hop counting unreliable.
      clientIpHeader: env.CLIENT_IP_HEADER ?? (env.RENDER_EXTERNAL_URL ? 'cf-connecting-ip' : undefined),
      authSecret: env.BETTER_AUTH_SECRET ?? devSecret,
      encryptionKey: env.ENCRYPTION_KEY ?? env.BETTER_AUTH_SECRET ?? devSecret,
      telegramApiUrl: env.TELEGRAM_API_URL,
    }
  })

export type Config = z.infer<typeof schema>

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config => schema.parse(env)
