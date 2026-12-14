import { mcp } from '@better-auth/mcp'
import { PASSWORD_MIN_LENGTH } from '@glim/contracts'
import { schema, type GlimDbOrTx, type GlimTx } from '@glim/db'
import { betterAuth, type Auth, type BetterAuthOptions } from 'better-auth'
import { drizzleAdapter } from 'better-auth/adapters/drizzle'
import { appOriginSchema, type AuthConfig } from '../config.js'
import { matchesRedirectUri, oauthScopes } from '../mcp/clients.js'
import { hashToken, lockActiveUser, newToken } from './common.js'

export function authOptions(config: AuthConfig, issuanceTx?: GlimTx): BetterAuthOptions {
  const origin = appOriginSchema.parse(config.appOrigin)
  const secure = origin.startsWith('https://')
  if (config.authSecret.length < 32) throw new Error('AUTH_SECRET must be at least 32 characters')
  return {
    baseURL: origin,
    // Hono strips /api/auth on dispatch so the provider issuer is the origin itself.
    basePath: '/',
    secret: config.authSecret,
    logger: { disabled: true },
    telemetry: { enabled: false },
    trustedOrigins: [origin],
    disabledPaths: [
      '/sign-up/email', '/mcp/register', '/oauth2/register', '/oauth2/create-client',
      '/admin/oauth2/create-client', '/request-password-reset', '/reset-password', '/change-password',
    ],
    emailAndPassword: { enabled: true, disableSignUp: true, minPasswordLength: PASSWORD_MIN_LENGTH },
    session: { cookieCache: { enabled: false }, disableSessionRefresh: true },
    advanced: {
      useSecureCookies: secure,
      crossSubDomainCookies: { enabled: false },
      defaultCookieAttributes: { httpOnly: true, sameSite: 'lax', secure },
    },
    plugins: [mcp({
      resource: `${origin}/mcp`, loginPage: '/login', consentPage: '/oauth/consent',
      scopes: oauthScopes, grantTypes: ['authorization_code', 'refresh_token'],
      disableJwtPlugin: true, requireOpenId: false, enforcePerClientResources: true,
      allowDynamicClientRegistration: false, allowUnauthenticatedClientRegistration: false,
      clientRegistrationRequirePKCE: true, validateRedirectUri: matchesRedirectUri,
      refreshTokenReuseInterval: 0, codeExpiresIn: 300,
      generateOpaqueAccessToken: newToken, generateRefreshToken: newToken,
      storeTokens: { hash: hashToken },
      // In 1.7.30 this hook runs after code validation, before either token
      // insert. Lock users before the session FKs, in the same order as disable.
      customTokenResponseFields: async ({ user, grantType }) => {
        if (issuanceTx && grantType === 'authorization_code' && user) {
          await lockActiveUser(issuanceTx, user.id)
        }
        return {}
      },
    })],
  }
}

function database(db: GlimDbOrTx) {
  return drizzleAdapter(db, { provider: 'pg', schema, usePlural: true })
}

export function createAuth(db: GlimDbOrTx, config: AuthConfig): Auth {
  const options = authOptions(config)
  // The shared HTTP handler cannot mint tokens outside the grant transaction.
  options.disabledPaths?.push('/oauth2/token')
  return betterAuth<BetterAuthOptions>({ ...options, database: database(db) })
}

export function tokenIssuer(tx: GlimTx, config: AuthConfig): Auth {
  return betterAuth<BetterAuthOptions>({ ...authOptions(config, tx), database: database(tx) })
}

// Session creation and deletion commit with their Glim audit entries.
export function authInTransaction(auth: Auth, tx: GlimTx): Auth {
  return betterAuth<BetterAuthOptions>({ ...auth.options, database: database(tx) })
}
