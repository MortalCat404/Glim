import { boolean, index, integer, jsonb, pgTable, text, unique, uuid } from 'drizzle-orm/pg-core'
import { instant, timestamps } from './common.js'
import { agentGrants, users } from './identity.js'

// Better Auth 1.7.30 uses opaque text IDs and camelCase adapter keys.
const id = () => text('id').primaryKey()
const userId = () => text('user_id').references(() => users.id, { onDelete: 'cascade' })
const optionalTimes = () => ({ createdAt: instant('created_at'), updatedAt: instant('updated_at') })

export const sessions = pgTable('sessions', {
  id: id(),
  token: text('token').notNull().unique(),
  userId: userId().notNull(),
  expiresAt: instant('expires_at').notNull(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  ...timestamps(),
}, t => [index('sessions_user_idx').on(t.userId)])

export const accounts = pgTable('accounts', {
  id: id(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: userId().notNull(),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: instant('access_token_expires_at'),
  refreshTokenExpiresAt: instant('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  ...timestamps(),
}, t => [
  unique('accounts_provider_account_unique').on(t.providerId, t.accountId),
  index('accounts_user_idx').on(t.userId),
])

export const verifications = pgTable('verifications', {
  id: id(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: instant('expires_at').notNull(),
  ...timestamps(),
}, t => [index('verifications_identifier_idx').on(t.identifier)])

export const oauthClients = pgTable('oauth_clients', {
  id: id(),
  clientId: text('client_id').notNull().unique(),
  clientSecret: text('client_secret'),
  clientDiscoveryId: text('client_discovery_id'),
  disabled: boolean('disabled').default(false),
  skipConsent: boolean('skip_consent'),
  enableEndSession: boolean('enable_end_session'),
  subjectType: text('subject_type'),
  scopes: text('scopes').array(),
  clientCredentialsScopes: text('client_credentials_scopes').array(),
  userId: userId(),
  ...optionalTimes(),
  name: text('name'),
  uri: text('uri'),
  icon: text('icon'),
  contacts: text('contacts').array(),
  tos: text('tos'),
  policy: text('policy'),
  softwareId: text('software_id'),
  softwareVersion: text('software_version'),
  softwareStatement: text('software_statement'),
  redirectUris: text('redirect_uris').array().notNull(),
  postLogoutRedirectUris: text('post_logout_redirect_uris').array(),
  backchannelLogoutUri: text('backchannel_logout_uri'),
  backchannelLogoutSessionRequired: boolean('backchannel_logout_session_required'),
  tokenEndpointAuthMethod: text('token_endpoint_auth_method'),
  applicationType: text('application_type'),
  jwks: text('jwks'),
  jwksUri: text('jwks_uri'),
  grantTypes: text('grant_types').array(),
  responseTypes: text('response_types').array(),
  requirePKCE: boolean('require_pkce'),
  dpopBoundAccessTokens: boolean('dpop_bound_access_tokens').default(false),
  referenceId: text('reference_id'),
  metadata: jsonb('metadata'),
}, t => [index('oauth_clients_user_idx').on(t.userId)])

export const oauthResources = pgTable('oauth_resources', {
  id: id(),
  identifier: text('identifier').notNull().unique(),
  name: text('name').notNull(),
  accessTokenTtl: integer('access_token_ttl'),
  refreshTokenTtl: integer('refresh_token_ttl'),
  signingAlgorithm: text('signing_algorithm'),
  signingKeyId: text('signing_key_id'),
  allowedScopes: text('allowed_scopes').array(),
  customClaims: jsonb('custom_claims'),
  dpopBoundAccessTokensRequired: boolean('dpop_bound_access_tokens_required').default(false),
  disabled: boolean('disabled').default(false),
  ...optionalTimes(),
  policyVersion: integer('policy_version').default(1),
  metadata: jsonb('metadata'),
})

const clientId = () => text('client_id').notNull()
  .references(() => oauthClients.clientId, { onDelete: 'cascade' })

export const oauthClientResources = pgTable('oauth_client_resources', {
  id: id(),
  clientId: clientId(),
  resourceId: text('resource_id').notNull().references(() => oauthResources.identifier, { onDelete: 'cascade' }),
  metadata: jsonb('metadata'),
  createdAt: instant('created_at'),
}, t => [
  unique('oauth_client_resources_pair_unique').on(t.clientId, t.resourceId),
  index('oauth_client_resources_resource_idx').on(t.resourceId),
])

const authorization = () => ({
  clientId: clientId(),
  referenceId: text('reference_id'),
  resources: text('resources').array(),
  requestedUserInfoClaims: text('requested_user_info_claims').array(),
  scopes: text('scopes').array().notNull(),
})

const tokenFields = () => ({
  ...authorization(),
  sessionId: text('session_id').references(() => sessions.id, { onDelete: 'set null' }),
  authorizationCodeId: text('authorization_code_id'),
  expiresAt: instant('expires_at'),
  createdAt: instant('created_at'),
  revoked: instant('revoked'),
  confirmation: jsonb('confirmation'),
  // Populated before the issuance transaction commits. Unbound rows are never accepted.
  grantId: uuid('grant_id').references(() => agentGrants.id, { onDelete: 'cascade' }),
  issuer: text('issuer'),
})

export const oauthRefreshTokens = pgTable('oauth_refresh_tokens', {
  id: id(),
  token: text('token').notNull().unique(),
  userId: userId().notNull(),
  ...tokenFields(),
  rotatedAt: instant('rotated_at'),
  rotationReplayResponse: text('rotation_replay_response'),
  rotationReplayExpiresAt: instant('rotation_replay_expires_at'),
  authTime: instant('auth_time'),
}, t => [
  index('oauth_refresh_client_idx').on(t.clientId),
  index('oauth_refresh_session_idx').on(t.sessionId),
  index('oauth_refresh_user_idx').on(t.userId),
  index('oauth_refresh_code_idx').on(t.authorizationCodeId),
  index('oauth_refresh_grant_idx').on(t.grantId),
])

export const oauthAccessTokens = pgTable('oauth_access_tokens', {
  id: id(),
  token: text('token').unique(),
  userId: userId(),
  ...tokenFields(),
  refreshId: text('refresh_id').references(() => oauthRefreshTokens.id, { onDelete: 'cascade' }),
}, t => [
  index('oauth_access_client_idx').on(t.clientId),
  index('oauth_access_session_idx').on(t.sessionId),
  index('oauth_access_user_idx').on(t.userId),
  index('oauth_access_code_idx').on(t.authorizationCodeId),
  index('oauth_access_refresh_idx').on(t.refreshId),
  index('oauth_access_grant_idx').on(t.grantId),
])

export const oauthConsents = pgTable('oauth_consents', {
  id: id(),
  userId: userId(),
  ...authorization(),
  ...optionalTimes(),
}, t => [
  index('oauth_consents_client_idx').on(t.clientId),
  index('oauth_consents_user_idx').on(t.userId),
])

export const oauthClientAssertions = pgTable('oauth_client_assertions', {
  id: id(),
  expiresAt: instant('expires_at').notNull(),
})
