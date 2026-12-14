import { lookup } from 'node:dns/promises'
import { BlockList, isIP } from 'node:net'
import {
  AiEngineSettingsDtoSchema, InstanceSettingsDtoSchema, UpdateAiEngineSettingsRequestSchema,
  type AiEngineSettingsDto, type InstanceSettingsDto, type StorageDriver, type SystemSettingKey,
  type WebActorContext,
} from '@glim/contracts'
import { auditService } from '@glim/core/audit'
import { policyService } from '@glim/core/policy'
import { domainEvents, systemSettings, type GlimDbOrTx } from '@glim/db'
import { inArray, sql } from 'drizzle-orm'
import { decryptApiKey, encryptApiKey } from './crypto.js'

const fields = {
  mode: 'AI_ENGINE_MODE', endpoint: 'AI_ENGINE_ENDPOINT', model: 'AI_ENGINE_MODEL',
  maxFrames: 'AI_MAX_FRAMES', minConfidence: 'AI_MIN_CONFIDENCE',
} as const
const keys: SystemSettingKey[] = [...Object.values(fields), 'AI_ENGINE_API_KEY']

export class AiSettingsError extends Error {
  constructor(readonly code: 'INSUFFICIENT_ROLE' | 'SSRF_BLOCKED') { super(code) }
}

const blocked = new BlockList()
for (const cidr of [
  '0.0.0.0/8', '10.0.0.0/8', '100.64.0.0/10', '127.0.0.0/8', '169.254.0.0/16',
  '172.16.0.0/12', '192.0.0.0/24', '192.168.0.0/16', '198.18.0.0/15', '224.0.0.0/3',
  '::/96', '::ffff:0:0/96', '64:ff9b::/96', '64:ff9b:1::/48', '2002::/16', 'fc00::/7',
  'fe80::/10', 'fec0::/10', 'ff00::/8',
]) {
  const [ip, prefix] = cidr.split('/')
  blocked.addSubnet(ip!, Number(prefix), ip!.includes(':') ? 'ipv6' : 'ipv4')
}

// Validate the merged settings so a mode-only patch cannot convert an internal
// endpoint into a cloud target. The worker independently pins DNS at egress.
async function validateEndpoint(mode: AiEngineSettingsDto['mode'], endpoint: string | null) {
  if (!endpoint) return
  const url = new URL(endpoint)
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || /[?#]/.test(endpoint)) {
    throw new AiSettingsError('SSRF_BLOCKED')
  }
  if (mode !== 'CLOUD_API') return
  const host = url.hostname.replace(/^\[|\]$|\.$/g, '')
  if (/(^|\.)(localhost|internal|local|home\.arpa)$/i.test(host)) throw new AiSettingsError('SSRF_BLOCKED')
  const addresses = isIP(host) ? [{ address: host }] : await lookup(host, { all: true }).catch(() => [])
  if (!addresses.length || addresses.some(({ address }) =>
    blocked.check(address, isIP(address) === 6 ? 'ipv6' : 'ipv4'))) throw new AiSettingsError('SSRF_BLOCKED')
}

async function readSettings(db: GlimDbOrTx) {
  const rows = await db.select({ key: systemSettings.key, value: systemSettings.value,
    secret: systemSettings.encryptedSecret }).from(systemSettings).where(inArray(systemSettings.key, keys))
  const values = new Map(rows.map(row => [row.key, row.value]))
  const secret = rows.find(row => row.key === 'AI_ENGINE_API_KEY')?.secret
  const dto = AiEngineSettingsDtoSchema.parse({
    mode: values.get(fields.mode) ?? 'DISABLED', endpoint: values.get(fields.endpoint) ?? null,
    model: values.get(fields.model) ?? null, maxFrames: values.get(fields.maxFrames) ?? 9,
    minConfidence: values.get(fields.minConfidence) ?? 0.65, hasApiKey: Boolean(secret),
  })
  return { dto, secret }
}

export async function getAiEngineSettings(db: GlimDbOrTx): Promise<AiEngineSettingsDto> {
  return (await readSettings(db)).dto
}

export async function getAiRuntimeConfig(db: GlimDbOrTx, masterKey: string) {
  const { dto, secret } = await readSettings(db)
  const apiKey = dto.mode !== 'DISABLED' && secret ? decryptApiKey(secret, masterKey) : null
  return { ...dto, apiKey }
}

export async function updateAiEngineSettings(db: GlimDbOrTx, actor: WebActorContext, rawInput: unknown,
  options: { masterKey: string; requestId: string }): Promise<AiEngineSettingsDto> {
  if (!policyService.canManageAdmin(actor)) throw new AiSettingsError('INSUFFICIENT_ROLE')
  const input = UpdateAiEngineSettingsRequestSchema.parse(rawInput)
  return db.transaction(async tx => {
    // Serialize partial updates even on a fresh instance with no rows to lock.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('glim.ai.settings'))`)
    const prior = await getAiEngineSettings(tx)
    await validateEndpoint(input.mode ?? prior.mode, input.endpoint === undefined ? prior.endpoint : input.endpoint)
    const changes: (typeof systemSettings.$inferInsert)[] = []
    for (const field of Object.keys(fields) as (keyof typeof fields)[]) {
      if (input[field] !== undefined) changes.push({ key: fields[field], value: input[field], updatedBy: actor.userId })
    }
    if (input.apiKey !== undefined) changes.push({
      key: 'AI_ENGINE_API_KEY', updatedBy: actor.userId, value: null,
      encryptedSecret: input.apiKey === null ? null : encryptApiKey(input.apiKey, options.masterKey),
    })
    if (changes.length === 0) return prior
    await tx.insert(systemSettings).values(changes).onConflictDoUpdate({
      target: systemSettings.key, set: {
        value: sql`excluded.value`, encryptedSecret: sql`excluded.encrypted_secret`, updatedBy: actor.userId,
        updatedAt: sql`now()`, version: sql`${systemSettings.version} + 1`,
      },
    })
    await tx.insert(domainEvents).values({ type: 'SETTINGS_CHANGED' })
    await auditService.record(tx, {
      action: 'AI_SETTINGS_UPDATE', resourceType: 'SETTINGS', outcome: 'SUCCESS',
      actorType: 'web', actorUserId: actor.userId, requestId: options.requestId,
    })
    return getAiEngineSettings(tx)
  })
}

export async function getInstanceSettings(db: GlimDbOrTx,
  runtime: { storageDriver: StorageDriver; sandboxEnabled: boolean }): Promise<InstanceSettingsDto> {
  const rows = await db.select({ key: systemSettings.key, value: systemSettings.value }).from(systemSettings)
    .where(inArray(systemSettings.key, ['APP_NAME', 'DEFAULT_LOCALE', 'WEBHOOK_ENABLED', 'WEBHOOK_PROVIDER']))
  const values = new Map(rows.map(row => [row.key, row.value]))
  return InstanceSettingsDtoSchema.parse({
    ...runtime, appName: values.get('APP_NAME') ?? 'Glim', defaultLocale: values.get('DEFAULT_LOCALE') ?? 'zh-CN',
    webhookEnabled: values.get('WEBHOOK_ENABLED') ?? false, webhookProvider: values.get('WEBHOOK_PROVIDER') ?? null,
    aiEngine: await getAiEngineSettings(db),
  })
}
