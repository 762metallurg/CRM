import { drizzleAdapter } from '@better-auth/drizzle-adapter/relations-v2'
import { passwordMaxLength, passwordMinLength, signUpSchema } from '@nytka/shared'
import { betterAuth } from 'better-auth'
import { APIError } from 'better-auth/api'
import { and, eq } from 'drizzle-orm'
import type { Config } from '../../platform/config.ts'
import type { Db } from '../../platform/db.ts'
import { googleAccountHooks, googleSignIn } from './google.ts'
import { hashPassword, isLegacyHash, verifyPassword } from './password.ts'
import * as schema from './schema.ts'

/** Set by the HTTP layer, used to rate limit per client. */
export const clientIpHeader = 'x-client-ip'

/** The auth routes take any string as a name, so apply the shared rule before it is stored. */
function validName(name: unknown) {
  const parsed = signUpSchema.shape.name.safeParse(name)
  if (!parsed.success) {
    throw new APIError('BAD_REQUEST', { code: 'INVALID_NAME', message: 'Name must be 1 to 100 characters' })
  }
  return parsed.data
}

/** Verifies a password and, when it matched an old scrypt hash, replaces that hash with Argon2id. */
async function verifyAndUpgrade(db: Db, { hash, password }: { hash: string; password: string }) {
  const valid = await verifyPassword(hash, password)
  if (valid && isLegacyHash(hash)) {
    // The salt makes the hash unique, so it identifies the one account that holds it.
    await db
      .update(schema.account)
      .set({ password: await hashPassword(password) })
      .where(and(eq(schema.account.providerId, 'credential'), eq(schema.account.password, hash)))
  }
  return valid
}

export function createAuth(db: Db, config: Config) {
  const google = config.googleSignIn ? googleSignIn(config.googleSignIn) : undefined
  return betterAuth({
    ...google,
    // Where a failed sign-in ends up when it cannot say for itself, such as an expired one.
    onAPIError: { errorURL: new URL('/login', config.appUrl).toString() },
    baseURL: config.appUrl,
    secret: config.authSecret,
    trustedOrigins: [config.appUrl],
    database: drizzleAdapter(db, { provider: 'pg', schema, transaction: true }),
    emailAndPassword: {
      enabled: true,
      minPasswordLength: passwordMinLength,
      maxPasswordLength: passwordMaxLength,
      password: { hash: hashPassword, verify: (input) => verifyAndUpgrade(db, input) },
    },
    advanced: {
      database: { generateId: false },
      ipAddress: { ipAddressHeaders: [clientIpHeader] },
      // Off by default under test, which would leave the check untested.
      disableOriginCheck: false,
    },
    telemetry: { enabled: false },
    databaseHooks: {
      account: google && googleAccountHooks,
      user: {
        create: { before: async (user) => ({ data: { name: validName(user.name) } }) },
        update: {
          before: async (user) => (user.name === undefined ? undefined : { data: { name: validName(user.name) } }),
        },
      },
    },
  })
}

export type Auth = ReturnType<typeof createAuth>
