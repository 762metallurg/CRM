import { drizzleAdapter } from '@better-auth/drizzle-adapter/relations-v2'
import { passwordMinLength } from '@nytka/shared'
import { betterAuth } from 'better-auth'
import type { Config } from '../../platform/config.ts'
import type { Db } from '../../platform/db.ts'
import * as schema from './schema.ts'

/** Set by the HTTP layer, used to rate limit per client. */
export const clientIpHeader = 'x-client-ip'

export function createAuth(db: Db, config: Config) {
  return betterAuth({
    baseURL: config.appUrl,
    secret: config.authSecret,
    trustedOrigins: [config.appUrl],
    database: drizzleAdapter(db, { provider: 'pg', schema, transaction: true }),
    emailAndPassword: { enabled: true, minPasswordLength: passwordMinLength },
    advanced: { database: { generateId: false }, ipAddress: { ipAddressHeaders: [clientIpHeader] } },
    telemetry: { enabled: false },
  })
}

export type Auth = ReturnType<typeof createAuth>
