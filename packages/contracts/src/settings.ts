import { z } from 'zod'
import { AiEngineModeSchema, LocaleSchema, StorageDriverSchema } from './enums.js'
import { fraction, httpUrl, text } from './internal.js'

export const SystemSettingKeySchema = z.enum([
  'APP_NAME', 'DEFAULT_LOCALE', 'AI_ENGINE_MODE', 'AI_ENGINE_ENDPOINT', 'AI_ENGINE_MODEL',
  'AI_ENGINE_API_KEY', 'AI_MAX_FRAMES', 'AI_MIN_CONFIDENCE',
  'WEBHOOK_ENABLED', 'WEBHOOK_PROVIDER', 'WEBHOOK_URL', 'WEBHOOK_SECRET', 'WEBHOOK_CHANNEL',
])

export const WebhookProviderSchema = z.enum(['generic', 'feishu', 'slack', 'discord'])

// Publicly readable base URLs cannot contain credentials or query parameters.
const endpoint = httpUrl.refine(value => {
  const url = URL.parse(value)
  return url !== null && !url.username && !url.password && !url.search && !url.hash
}, 'Use a base URL without credentials, query or fragment')

const aiEngine = z.strictObject({
  mode: AiEngineModeSchema,
  endpoint: endpoint.nullable(),
  model: text.nullable(),
  maxFrames: z.int().positive(),
  minConfidence: fraction,
})

export const AiEngineSettingsDtoSchema = aiEngine.extend({
  hasApiKey: z.boolean(),
})

export const UpdateAiEngineSettingsRequestSchema = aiEngine.partial().extend({
  // Omission retains the stored key. Null clears it.
  apiKey: z.string().min(1).nullish(),
}).refine(value => Object.keys(value).length > 0, 'Provide a settings change')

export const TestAiEngineConnectionRequestSchema = z.strictObject({
  mode: AiEngineModeSchema.exclude(['DISABLED']),
  endpoint,
  model: text,
  apiKey: z.string().regex(/^[\x21-\x7e]+$/).optional(),
})

export const TestAiEngineConnectionResponseSchema = z.strictObject({
  ok: z.boolean(),
  status: z.int().min(100).max(599).optional(),
  latencyMs: z.int().nonnegative(),
  errorCode: z.enum(['AI_PROVIDER_ERROR', 'TIMEOUT']).optional(),
})

export const InstanceSettingsDtoSchema = z.strictObject({
  appName: text,
  defaultLocale: LocaleSchema,
  storageDriver: StorageDriverSchema,
  sandboxEnabled: z.boolean(),
  aiEngine: AiEngineSettingsDtoSchema,
  webhookEnabled: z.boolean(),
  webhookProvider: WebhookProviderSchema.nullable(),
})

export type SystemSettingKey = z.infer<typeof SystemSettingKeySchema>
export type WebhookProvider = z.infer<typeof WebhookProviderSchema>
export type AiEngineSettingsDto = z.infer<typeof AiEngineSettingsDtoSchema>
export type UpdateAiEngineSettingsRequest = z.infer<typeof UpdateAiEngineSettingsRequestSchema>
export type TestAiEngineConnectionRequest = z.infer<typeof TestAiEngineConnectionRequestSchema>
export type TestAiEngineConnectionResponse = z.infer<typeof TestAiEngineConnectionResponseSchema>
export type InstanceSettingsDto = z.infer<typeof InstanceSettingsDtoSchema>
