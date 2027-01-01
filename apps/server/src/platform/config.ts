import { z } from 'zod'

const devSecret = 'nytka-development-secret-do-not-use-in-production'

export interface GoogleConfig {
  clientId: string
  clientSecret: string
  /** Lower case. Never empty. */
  allowedEmails: ReadonlySet<string>
  urls: { auth: string; token: string; revoke: string; gmail: string; calendar: string }
}

export interface GoogleSignInConfig {
  clientId: string
  clientSecret: string
  authUrl: string
  tokenUrl: string
}

/** Signing in with Google needs only the client. The list of addresses limits which mailbox may be connected. */
function googleSignInConfig(env: {
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  GOOGLE_API_URL?: string
}): GoogleSignInConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim()
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim()
  if (!clientId || !clientSecret) return null
  const fake = env.GOOGLE_API_URL?.replace(/\/$/, '') || undefined
  return {
    clientId,
    clientSecret,
    authUrl: `${fake ?? 'https://accounts.google.com'}/o/oauth2/v2/auth`,
    tokenUrl: `${fake ?? 'https://oauth2.googleapis.com'}/token`,
  }
}

function googleConfig(env: {
  GOOGLE_CLIENT_ID?: string
  GOOGLE_CLIENT_SECRET?: string
  GOOGLE_ALLOWED_EMAILS?: string
  GOOGLE_API_URL?: string
}): GoogleConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim()
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim()
  const allowedEmails = new Set(
    (env.GOOGLE_ALLOWED_EMAILS ?? '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean),
  )
  if (!clientId || !clientSecret || allowedEmails.size === 0) return null
  const fake = env.GOOGLE_API_URL?.replace(/\/$/, '') || undefined
  return {
    clientId,
    clientSecret,
    allowedEmails,
    urls: {
      auth: `${fake ?? 'https://accounts.google.com'}/o/oauth2/v2/auth`,
      token: `${fake ?? 'https://oauth2.googleapis.com'}/token`,
      revoke: `${fake ?? 'https://oauth2.googleapis.com'}/revoke`,
      gmail: `${fake ?? 'https://gmail.googleapis.com'}/gmail/v1/users/me`,
      calendar: `${fake ?? 'https://www.googleapis.com'}/calendar/v3`,
    },
  }
}

/** The assistant's model, behind any OpenAI-compatible address: a LiteLLM proxy or a provider itself. */
export interface LlmConfig {
  baseUrl: string
  apiKey: string
  model: string
}

/** Without all three the assistant is off. */
function llmConfig(env: { LLM_BASE_URL?: string; LLM_API_KEY?: string; LLM_MODEL?: string }): LlmConfig | null {
  const baseUrl = env.LLM_BASE_URL?.replace(/\/$/, '')
  const apiKey = env.LLM_API_KEY?.trim()
  const model = env.LLM_MODEL?.trim()
  return baseUrl && apiKey && model ? { baseUrl, apiKey, model } : null
}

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
    // The id and secret switch on signing in with Google. Gmail and Calendar need all three.
    GOOGLE_CLIENT_ID: z.string().optional(),
    GOOGLE_CLIENT_SECRET: z.string().optional(),
    // Comma-separated addresses that may be connected. Empty means nobody.
    GOOGLE_ALLOWED_EMAILS: z.string().optional(),
    // Tests point this at a stand-in, which then serves every Google host.
    GOOGLE_API_URL: z.url().optional().or(z.literal('')),
    // The assistant needs all three.
    LLM_BASE_URL: z.url().optional().or(z.literal('')),
    LLM_API_KEY: z.string().optional(),
    LLM_MODEL: z.string().optional(),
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
      google: googleConfig(env),
      googleSignIn: googleSignInConfig(env),
      llm: llmConfig(env),
    }
  })

export type Config = z.infer<typeof schema>

export const loadConfig = (env: NodeJS.ProcessEnv = process.env): Config => schema.parse(env)
