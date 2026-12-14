import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { McpScopeSchema } from '@glim/contracts'
import { oauthClients, oauthClientResources, oauthResources, type GlimDb } from '@glim/db'
import { z } from 'zod'
import { appOriginSchema } from '../config.js'

export const oauthScopes = [...McpScopeSchema.options, 'offline_access']

export function verifyPkceS256(verifier: string, challenge: string, method: string) {
  if (method !== 'S256' || !/^[a-zA-Z0-9._~-]{43,128}$/.test(verifier) ||
    !/^[a-zA-Z0-9_-]{43}$/.test(challenge)) return false
  const expected = createHash('sha256').update(verifier, 'ascii').digest('base64url')
  return timingSafeEqual(Buffer.from(expected), Buffer.from(challenge))
}

// Match the original bytes. URL canonicalization alone accepts aliases such as 127.1.
function loopbackKey(value: string) {
  const match = /^http:\/\/(127\.0\.0\.1|\[::1\]):([1-9]\d{0,4})(\/[^#\\\s]*)$/.exec(value)
  if (!match || Number(match[2]) > 65535 || !URL.canParse(value)) return
  const url = new URL(value)
  if (url.pathname + url.search !== match[3]) return
  return match[1] + match[3]!
}

export function isLoopbackRedirectUri(value: string) {
  return loopbackKey(value) !== undefined
}

// RFC 8252 permits an ephemeral port at authorization. The plugin binds the
// entire resulting URI (including that port) to the subsequent code exchange.
export function matchesRedirectUri(value: string, registered: readonly string[]) {
  const key = loopbackKey(value)
  return key !== undefined && registered.some(uri => loopbackKey(uri) === key)
}

export const registeredClientSchema = z.strictObject({
  clientId: z.string().regex(/^[A-Za-z0-9._-]{1,128}$/),
  name: z.string().trim().min(1).max(128),
  redirectUris: z.array(z.string().refine(isLoopbackRedirectUri)).min(1),
})

// Trusted provisioning only. No network fetch of arbitrary client metadata.
export async function registerMcpClient(db: GlimDb, appOrigin: string,
  input: z.input<typeof registeredClientSchema>) {
  const client = registeredClientSchema.parse(input)
  const identifier = `${appOriginSchema.parse(appOrigin)}/mcp`
  await db.transaction(async tx => {
    await tx.insert(oauthResources).values({ id: randomUUID(), name: 'Glim MCP', identifier })
      .onConflictDoNothing({ target: oauthResources.identifier })
    await tx.insert(oauthClients).values({
      id: randomUUID(), ...client, applicationType: 'native', tokenEndpointAuthMethod: 'none',
      skipConsent: false, requirePKCE: true, scopes: oauthScopes, responseTypes: ['code'],
      grantTypes: ['authorization_code', 'refresh_token'], createdAt: new Date(), updatedAt: new Date(),
    })
    await tx.insert(oauthClientResources).values({
      id: randomUUID(), clientId: client.clientId, resourceId: identifier, createdAt: new Date(),
    })
  })
}
