// "Sign in with Google". Basic scopes only; connecting Gmail and Calendar is a separate consent (modules/google).
import { signUpSchema } from '@nytka/shared'
import type { BetterAuthOptions, BetterAuthPlugin } from 'better-auth'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { validateAuthorizationCode } from 'better-auth/oauth2'
import type { GoogleSignInConfig } from '../../platform/config.ts'

const nameRule = signUpSchema.shape.name

/** Google names have no length rule and may be missing, and a name must never stop a sign-in. */
export function accountName(name: unknown, email: string) {
  const shorten = (value: string) => value.trim().slice(0, 100).toWellFormed()
  const given = typeof name === 'string' ? shorten(name) : ''
  return nameRule.safeParse(given).success ? given : shorten(email.split('@')[0] ?? email)
}

/** Signing in needs to know who someone is, not access to anything, so no Google token is ever stored. */
const withoutTokens = async () => ({ data: { accessToken: null, refreshToken: null, idToken: null } })

/** better-auth has the token endpoint built in, and tests have to point it at a stand-in. */
const tokenEndpoint = (google: GoogleSignInConfig): BetterAuthPlugin => ({
  id: 'nytka-google-endpoint',
  init: (ctx) => ({
    context: {
      socialProviders: ctx.socialProviders.map((provider) =>
        provider.id !== 'google'
          ? provider
          : {
              ...provider,
              validateAuthorizationCode: (request: { code: string; codeVerifier?: string; redirectURI: string }) =>
                validateAuthorizationCode({
                  ...request,
                  options: { clientId: google.clientId, clientSecret: google.clientSecret },
                  tokenEndpoint: google.tokenUrl,
                }),
            },
      ),
    },
  }),
})

/** The better-auth options that switch Google sign-in on. */
export function googleSignIn(google: GoogleSignInConfig) {
  return {
    socialProviders: {
      google: {
        clientId: google.clientId,
        clientSecret: google.clientSecret,
        authorizationEndpoint: google.authUrl,
        // Otherwise Google adds what the same person granted this client before, such as Gmail.
        includeGrantedScopes: false,
        disableIdTokenSignIn: true,
        // An invitation is for one address, so let people choose which of theirs to use.
        prompt: 'select_account',
        mapProfileToUser: (profile: { name?: string; email: string }) => ({
          name: accountName(profile.name, profile.email),
          image: undefined,
        }),
      },
    },
    user: {
      // People are told apart, and invited, by email: Google has to vouch for the address.
      validateUserInfo: ({ user, source }) =>
        source.method === 'oauth' && !user.emailVerified ? { error: 'email_not_verified' } : undefined,
    },
    // Password sign-up does not prove who owns an address, so a Google login is never joined to an existing
    // account by it: whoever registered first would share the account with the address's real owner.
    account: { accountLinking: { enabled: false } },
    // Routes that would ask Google for more, or hand out its tokens.
    disabledPaths: ['/link-social', '/unlink-account', '/get-access-token', '/refresh-token', '/account-info'],
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // The browser says where to come back to, never what to ask Google for.
        if (ctx.path === '/sign-in/social' && (ctx.body?.scopes || ctx.body?.additionalParams)) {
          throw new APIError('BAD_REQUEST', { code: 'UNSUPPORTED_FIELD', message: 'Not supported' })
        }
      }),
    },
    plugins: [tokenEndpoint(google)],
  } satisfies Partial<BetterAuthOptions>
}

/** Password accounts are written by the password routes, which hold no tokens. */
export const googleAccountHooks = { create: { before: withoutTokens }, update: { before: withoutTokens } }
