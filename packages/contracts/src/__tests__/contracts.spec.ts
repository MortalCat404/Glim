import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import type { AssetDto } from '@glim/contracts/assets'
import * as C from '../index.js'

const id = '11111111-1111-4111-8111-111111111111'
const techniqueId = '22222222-2222-4222-8222-222222222222'
const now = '2026-12-14T01:00:00Z'
const timestamps = { createdAt: now, updatedAt: now }
const region = { x: 0, y: 0.25, width: 1, height: 0.75 }
const whole = { techniqueId, scopeType: 'WHOLE' } as const
const annotation = {
  ...whole, id, assetId: id, state: 'AI', confidence: 0.8, ...timestamps,
} satisfies C.AnnotationDto

const asset = {
  id, code: 'A-101', ownerId: 'member', title: null, whySaved: null,
  sourceUrl: null, sourceDomain: null, licenseType: 'INTERNAL_ORIGINAL', licenseInfo: null,
  mediaType: 'IMAGE', origin: 'TEAM', spaceType: 'TEAM_PUBLIC', spaceId: null, status: 'ACTIVE',
  processState: 'READY', processError: null, currentVersion: 1,
  width: 400, height: 300, durationMs: null, thumbHash: null, dominantColors: ['#123abc'],
  sha256: 'a'.repeat(64), phash: '01'.repeat(32),
  motionKind: null, motionCode: null, motionParams: null, motionIdea: null,
  useTags: [], styleTags: [], completeness: 0, isFeatured: false, citationCount: 0,
  annotations: [annotation], ...timestamps,
} satisfies AssetDto

it('permits only a digest in compact motion cards and keeps full summaries separate', () => {
  const gallery = C.GalleryCardDtoSchema.strip().parse({
    ...asset, mediaType: 'UI_MOTION', motionKind: 'CODE', motionCodeHash: 'b'.repeat(64), techniqueIds: [],
  })
  expect(C.GalleryCardDtoSchema.parse(gallery)).toEqual(gallery)
  for (const patch of [{ motionCode: 'move()' }, { motionCodeHash: 'short' }, { sourceUrl: null }]) {
    expect(C.GalleryCardDtoSchema.safeParse({ ...gallery, ...patch }).success).toBe(false)
  }
  expect(C.AssetSummaryDtoSchema.safeParse({ ...gallery, sourceUrl: null, sourceDomain: null }).success).toBe(false)
})

describe('my contributions', () => {
  const stats = { publishedCount: 1, totalCitations: 2, weeklyCitations: 1, inboxPendingCount: 0, staleInboxCount: 0 }
  const citation = {
    id, assetId: id, assetCode: asset.code, assetTitle: null, actorName: 'Alex', agentClientName: null,
    source: 'WEB_COPY', target: 'CODE_AGENT', createdAt: now,
  } satisfies C.ContributionCitationDto

  it('accepts the complete gallery projection and rejects non-card fields', () => {
    const summary = C.AssetSummaryDtoSchema.strip().parse({ ...asset, techniqueIds: [techniqueId] })
    const response = { stats, assets: [summary], recentCitations: [citation] }
    expect(C.MyContributionsResponseSchema.parse(response)).toEqual(response)
    expect(C.MyContributionsResponseSchema.safeParse({ ...response, email: 'private' }).success).toBe(false)
    expect(C.AssetSummaryDtoSchema.safeParse({ ...summary, originalStorageKey: 'private' }).success).toBe(false)
    expect(C.AssetSummaryDtoSchema.safeParse({ ...summary, techniqueIds: ['bad'] }).success).toBe(false)
  })

  it('requires non-negative integer counts for every metric', () => {
    for (const key of Object.keys(stats)) {
      for (const value of [-1, 1.5, undefined]) {
        expect(C.ContributionStatsDtoSchema.safeParse({ ...stats, [key]: value }).success).toBe(false)
      }
    }
  })

  it('allows nullable agent and target fields without disclosing identity or collection metadata', () => {
    const agent = { ...citation, source: 'MCP_AGENT', agentClientName: 'Studio', target: null }
    expect(C.ContributionCitationDtoSchema.parse(agent)).toEqual(agent)
    for (const patch of [{ email: 'private' }, { collectionId: id }, { collectionName: 'private' }, { grantId: id },
      { id: 'bad' }, { assetId: 'bad' }, { assetCode: '123' }, { actorName: ' ' }, { source: 'UNKNOWN' },
      { createdAt: 'yesterday' }, { target: 'UNKNOWN' }]) {
      expect(C.ContributionCitationDtoSchema.safeParse({ ...citation, ...patch }).success).toBe(false)
    }
  })
})

it('keeps the media filters in display order and protects the frozen constants', () => {
  expect(C.DOMAIN_MEDIA_APPLICABILITY).toEqual({
    VIDEO: ['camera_movement', 'lighting', 'motion', 'art_style', 'editing', 'color', 'composition', 'typography'],
    IMAGE: ['lighting', 'art_style', 'diagram', 'composition', 'color', 'typography'],
    UI_MOTION: ['motion', 'web_interaction', 'art_style', 'diagram', 'ui_component', 'typography'],
  })
  expect(Object.isFrozen(C.DOMAIN_MEDIA_APPLICABILITY)).toBe(true)
  expect(Object.values(C.DOMAIN_MEDIA_APPLICABILITY).every(Object.isFrozen)).toBe(true)
  expect(Object.isFrozen(C.UPLOAD_LIMITS_BYTES)).toBe(true)
})

describe('upload and capture limits', () => {
  it.each([
    ['IMAGE', 'image/png', 20 * 1024 * 1024],
    ['VIDEO', 'video/mp4', 200 * 1024 * 1024],
    ['UI_MOTION', 'video/webm', 200 * 1024 * 1024],
  ] as const)('checks %s in bytes, including the exact limit', (mediaType, mimeType, max) => {
    const request = { fileName: 'sample', mediaType, mimeType }
    for (const sizeBytes of [1, max - 1, max]) {
      expect(C.InitUploadRequestSchema.safeParse({ ...request, sizeBytes }).success).toBe(true)
    }
    for (const sizeBytes of [-1, 0, 1.5, max + 1]) {
      const result = C.InitUploadRequestSchema.safeParse({ ...request, sizeBytes })
      expect(result.error?.issues[0]?.path).toEqual(['sizeBytes'])
    }
  })

  it('measures motion code in UTF-8 bytes, preserving whitespace', () => {
    const motionCode = 'é'.repeat(256 * 1024)
    expect(C.CreateAssetRequestSchema.parse({ motionCode }).motionCode).toBe(motionCode)
    expect(C.CreateAssetRequestSchema.safeParse({ motionCode: motionCode + 'x' }).success).toBe(false)
    expect(C.UpdateAssetRequestSchema.safeParse({ motionCode: motionCode + 'x' }).success).toBe(false)
    expect(C.CreateAssetRequestSchema.parse({ motionCode: '  a  ' }).motionCode).toBe('  a  ')
  })

  it('allows each source alone, without descriptive fields', () => {
    const motionIdea = { trigger: 'hover', change: 'grow', endState: 'rest' }
    for (const input of [{ uploadSessionId: id }, { sourceUrl: 'https://example.org' },
      { motionCode: 'fade()' }, { motionIdea }]) {
      expect(C.CreateAssetRequestSchema.parse(input)).toEqual(input)
    }
    for (const input of [{}, { mediaType: 'IMAGE' }, { whySaved: 'note' }, { sourceUrl: 'file:///a' },
      { motionCode: '  ' }, { motionCode: 'x', motionIdea }, { motionIdea, mediaType: 'VIDEO' },
      { motionCode: 'x', motionKind: 'IDEA' }]) {
      expect(C.CreateAssetRequestSchema.safeParse(input).success).toBe(false)
    }
    expect(C.UpdateAssetRequestSchema.safeParse({ motionCode: 'x', motionIdea }).success).toBe(false)
  })

  it('keeps upload authorization out of session reads', () => {
    const session = {
      id, ownerId: 'member', mediaType: 'IMAGE', fileName: 'test.png', mimeType: 'image/png',
      sizeBytes: 10, storageDriver: 'local', status: 'INITIATED',
      createdAt: now, expiresAt: now, assetId: null, completedAt: null,
    }
    const upload = { sessionId: id, method: 'PUT', headers: {}, expiresAt: now }
    for (const uploadUrl of ['/tmp-uploads/file', 'https://example.org/file']) {
      expect(C.InitUploadResponseSchema.safeParse({ ...upload, uploadUrl }).success).toBe(true)
      expect(C.UploadSessionDtoSchema.safeParse({ ...session, uploadUrl }).success).toBe(false)
    }
    expect(C.UploadSessionDtoSchema.parse(session)).toEqual(session)
    expect(C.InitUploadResponseSchema.safeParse({ ...upload, uploadUrl: '//example.org' }).success).toBe(false)
  })
})

describe('scope invariants for annotations', () => {
  const range = { scopeType: 'TIME_RANGE', startMs: 0, endMs: 1 }
  const area = { scopeType: 'REGION', region }
  it.each([
    ['create', C.CreateAnnotationRequestSchema, { techniqueId }],
    ['update', C.UpdateAnnotationRequestSchema, {}],
    ['confirm', C.ConfirmAnnotationRequestSchema, {}],
    ['read', C.AnnotationDtoSchema, annotation],
  ] as const)('validates %s with the same geometry rules', (_, schema, base) => {
    for (const valid of [whole, range, area, { ...whole, region: null, startMs: null, endMs: null }]) {
      expect(schema.safeParse({ ...base, ...valid }).success).toBe(true)
    }
    for (const invalid of [
      { ...range, startMs: -1 }, { ...range, endMs: 0 }, { ...range, startMs: 2 },
      { ...range, startMs: null }, { ...range, endMs: undefined }, { ...range, region },
      { ...area, region: undefined }, { ...area, startMs: 0 }, { ...area, endMs: 4 },
      { ...whole, startMs: 0 }, { ...whole, endMs: 20 }, { ...whole, region },
    ]) {
      expect(schema.safeParse({ ...base, ...invalid }).success).toBe(false)
    }
  })

  it('allows a note patch and unchanged confirmation, never unscoped geometry', () => {
    expect(C.UpdateAnnotationRequestSchema.parse({ note: 'ease out' })).toEqual({ note: 'ease out' })
    expect(C.ConfirmAnnotationRequestSchema.parse({})).toEqual({})
    expect(C.UpdateAnnotationRequestSchema.safeParse({ startMs: 0, endMs: 4 }).success).toBe(false)
    expect(C.ConfirmAnnotationRequestSchema.safeParse({ region }).success).toBe(false)
    expect(C.UpdateAnnotationRequestSchema.safeParse({ region: null }).success).toBe(false)
    expect(C.ConfirmAnnotationRequestSchema.safeParse({ startMs: null }).success).toBe(false)
  })

  it.each(['x', 'y', 'width', 'height'])('bounds normalized %s', key => {
    for (const value of [-0.01, 1.01]) {
      expect(C.NormalizedRegionSchema.safeParse({ ...region, [key]: value }).success).toBe(false)
    }
  })
})

describe('asset reads and archival', () => {
  it('supports exact URL matches alongside content and perceptual hashes', () => {
    const match = { assetId: id, code: asset.code, hammingDistance: null }
    for (const matchType of ['SHA256', 'PHASH', 'SOURCE_URL']) {
      const dto = { ...match, matchType, hammingDistance: matchType === 'PHASH' ? 6 : null }
      expect(C.DuplicateMatchDtoSchema.parse(dto)).toEqual(dto)
    }
    expect(C.DuplicateMatchDtoSchema.safeParse({ ...match, matchType: 'SOURCE_DOMAIN' }).success).toBe(false)
  })

  it('checks the binary pHash, sha256 and completeness', () => {
    expect(C.AssetDtoSchema.parse(asset)).toEqual(asset)
    expect(C.AssetDtoSchema.safeParse({ ...asset, completeness: 100, phash: null }).success).toBe(true)
    for (const patch of [
      { phash: '0'.repeat(63) }, { phash: '1'.repeat(65) }, { phash: 'f'.repeat(64) },
      { sha256: 'x'.repeat(64) }, { completeness: -1 }, { completeness: 101 },
    ]) {
      expect(C.AssetDtoSchema.safeParse({ ...asset, ...patch }).success).toBe(false)
    }
  })

  it('requires explicit confirmation and returns only the five tombstone fields', () => {
    const tombstone = {
      id, code: 'A-101', status: 'ARCHIVED', archivedAt: now, archiveReason: 'Retired',
    }
    expect(C.ArchiveAssetRequestSchema.safeParse({ confirm: true, reason: 'Retired' }).success).toBe(true)
    expect(C.ArchiveAssetRequestSchema.safeParse({ confirm: false, reason: 'Retired' }).success).toBe(false)
    expect(C.ArchiveAssetRequestSchema.safeParse({ confirm: true, reason: ' ' }).success).toBe(false)
    expect(C.AssetTombstoneDtoSchema.parse(tombstone)).toEqual(tombstone)
    expect(Object.keys(C.AssetTombstoneDtoSchema.shape).sort()).toEqual(Object.keys(tombstone).sort())
    expect(C.AssetTombstoneDtoSchema.safeParse({ ...tombstone, status: 'ACTIVE' }).success).toBe(false)
    for (const key of ['title', 'sourceUrl', 'whySaved', 'thumbHash', 'motionCode', 'annotations']) {
      expect(C.AssetTombstoneDtoSchema.safeParse({ ...tombstone, [key]: 'private' }).success).toBe(false)
    }
  })
})

const promptRequest = {
  items: [{ assetId: id, borrow: ['lighting'], doNotBorrow: ['logo'] }],
  purpose: 'Study lighting', target: 'IMAGE_GEN', locale: 'en',
} satisfies C.CompilePromptRequest
const promptResponse = {
  prompt: 'Study the lighting only',
  skeleton: {
    source: 'A-101', borrow: 'soft light', doNotBorrow: 'logo',
    purpose: 'Study lighting', outputGuidance: 'Describe the light',
  },
  warnings: [{ code: 'INSPIRATION_GUARDRAIL', assetIds: [id], message: 'Inspiration only' }],
} satisfies C.CompilePromptResponse

describe('prompt compiler and pick links', () => {
  it.each([0, 1, 20, 21])('validates a basket with %i items', length => {
    const items = Array.from({ length }, () => ({ assetId: id }))
    const result = C.CompilePromptRequestSchema.safeParse({ ...promptRequest, items })
    expect(result.success).toBe(length >= 1 && length <= 20)
  })

  it('requires purpose, a supported target and a complete output skeleton', () => {
    expect(C.CompilePromptRequestSchema.parse(promptRequest)).toEqual(promptRequest)
    for (const patch of [{ purpose: ' ' }, { target: 'OTHER' }, { locale: 'fr' }, { items: [{}] }]) {
      expect(C.CompilePromptRequestSchema.safeParse({ ...promptRequest, ...patch }).success).toBe(false)
    }
    expect(C.CompilePromptResponseSchema.parse(promptResponse)).toEqual(promptResponse)
    const skeleton = { ...promptResponse.skeleton, outputGuidance: undefined }
    expect(C.CompilePromptResponseSchema.safeParse({ ...promptResponse, skeleton }).success).toBe(false)
  })

  it('shares asset codes and exposes only a count for filtered entries', () => {
    expect(C.SharePickQuerySchema.parse({ pick: 'A-101,A-104' }).pick).toBe('A-101,A-104')
    for (const pick of ['', 'A-101,', 'A-100,T-101', Array(21).fill('A-1').join(',')]) {
      expect(C.SharePickQuerySchema.safeParse({ pick }).success).toBe(false)
    }
    const result = { items: [], filteredCount: 1 }
    expect(C.SharePickResolutionSchema.parse(result)).toEqual(result)
    expect(C.SharePickResolutionSchema.safeParse({ ...result, filteredIds: [id] }).success).toBe(false)
  })
})

describe('policy inputs and decisions', () => {
  const actor = { userId: 'member', role: 'MEMBER', status: 'ACTIVE', projectSpaceIds: [id] }
  const web = { type: 'web', ...actor }
  const mcp = {
    type: 'mcp', ...actor, grantId: id, grantRevoked: false, grantExpiresAt: null,
    scopes: ['glim:read'], allowConfidentialRead: false,
  }

  it('discriminates web and MCP without silently dropping grant fields', () => {
    expect(C.ActorContextSchema.parse(web)).toEqual(web)
    expect(C.ActorContextSchema.parse(mcp)).toEqual(mcp)
    for (const invalid of [
      { ...web, type: 'system' }, { ...web, type: 'mcp' }, { ...mcp, type: 'web' },
      { ...mcp, scopes: ['glim:admin'] }, { ...mcp, grantRevoked: undefined },
    ]) {
      expect(C.ActorContextSchema.safeParse(invalid).success).toBe(false)
    }
  })

  it('preserves revoked and disabled states for the policy service', () => {
    const revoked = { ...mcp, grantRevoked: true, status: 'DISABLED', grantExpiresAt: now }
    expect(C.ActorContextSchema.parse(revoked)).toEqual(revoked)
    const project = {
      id, ownerId: 'member', spaceType: 'PROJECT_SPACE', spaceId: id, spaceEmbargoUntil: now,
      licenseType: 'CONFIDENTIAL', status: 'ACTIVE',
    }
    expect(C.AssetPolicyTargetSchema.parse(project)).toEqual(project)
  })

  it('keeps tombstone access separate from exactly seven capability flags', () => {
    const capabilities = {
      canView: true, canReadMedia: true, canEdit: false, canArchive: false,
      canExportPrompt: false, canReadViaAgent: false, canSendToCloudAI: false,
    }
    const decision = {
      capabilities, canViewTombstone: false, effectiveSpaceType: 'TEAM_PUBLIC',
      requiresInspirationGuardrail: false,
      denyReasons: [{ capability: 'canReadViaAgent', code: 'CONFIDENTIAL_BLOCKED' }],
    }
    expect(C.PolicyDecisionSchema.parse(decision)).toEqual(decision)
    expect(C.PolicyCapabilitiesSchema.safeParse({ ...capabilities, canViewTombstone: true }).success).toBe(false)
    expect(C.PolicyCapabilitiesSchema.safeParse({ ...capabilities, canEdit: undefined }).success).toBe(false)
    expect(C.PolicyDenyReasonSchema.safeParse({ capability: 'canDelete', code: 'FORBIDDEN' }).success).toBe(false)
  })
})

describe('MCP tool contracts', () => {
  const technique = {
    id: techniqueId, code: 'T-101', domainId: id, nameZh: '逆光', nameEn: 'Backlight',
    aliasesZh: [], aliasesEn: [], summaryZh: '', summaryEn: '', implementationGuideZh: '',
    implementationGuideEn: '', promptSnippetZh: '', promptSnippetEn: '', rhythmTags: [],
    demoAssetId: null, status: 'ACTIVE', mergedIntoId: null,
  } satisfies C.TechniqueDto
  const draft = { assetId: id, spaceType: 'PERSONAL_DRAFT' as const, annotations: [annotation] }
  const samples = {
    search_assets: [{ query: 'light', origin: 'SEED' }, { items: [], nextCursor: null }],
    get_asset: [{ assetId: id }, { asset, markdown: '# A-101' }],
    search_techniques: [{ query: '逆光' }, { items: [technique], nextCursor: null }],
    get_technique: [{ techniqueId }, { technique, relations: [], demoAsset: null }],
    list_taxonomy: [{}, { updatedAt: now, domains: [], techniques: [technique], relations: [] }],
    compose_reference_prompt: [promptRequest, promptResponse],
    record_citation: [
      { assetId: id, idempotencyKey: 'copy-1' },
      { id, assetId: id, userId: 'member', grantId: id, source: 'MCP_AGENT',
        target: null, collectionId: null, createdAt: now },
    ],
    submit_draft: [
      { motionCode: 'fade()', annotations: [whole] },
      { ...draft, code: 'A-101', status: 'ACTIVE' },
    ],
    list_inbox: [{}, { items: [{ ...asset, spaceType: 'PERSONAL_DRAFT' }], nextCursor: null }],
    suggest_annotations: [{ assetId: id, annotations: [whole] }, draft],
  } satisfies { [K in C.McpToolName]: [C.McpToolInput<K>, C.McpToolOutput<K>] }

  it('freezes the exact ten tool names, scopes and registrations', () => {
    const scopes = {
      search_assets: 'glim:read', get_asset: 'glim:read', search_techniques: 'glim:read',
      get_technique: 'glim:read', list_taxonomy: 'glim:read', compose_reference_prompt: 'glim:read',
      record_citation: 'glim:cite', submit_draft: 'glim:inbox:write',
      list_inbox: 'glim:inbox:write', suggest_annotations: 'glim:inbox:write',
    }
    expect([...C.McpToolNameSchema.options].sort()).toEqual(Object.keys(scopes).sort())
    expect(Object.keys(C.MCP_TOOL_SCHEMAS).sort()).toEqual(Object.keys(scopes).sort())
    expect(C.MCP_TOOL_SCOPES).toEqual(scopes)
    expect(Object.isFrozen(C.MCP_TOOL_SCOPES)).toBe(true)
    expect(Object.isFrozen(C.MCP_TOOL_SCHEMAS)).toBe(true)
  })

  it.each(C.McpToolNameSchema.options)('%s has usable strict input and output', name => {
    const { input, output } = C.MCP_TOOL_SCHEMAS[name]
    const [request, response] = samples[name]
    expect(input.safeParse(request).success).toBe(true)
    expect(output.safeParse(response).success).toBe(true)
    expect(input.safeParse({ ...request, ownerId: 'other' }).success).toBe(false)
    expect(output.safeParse({ ...response, accessToken: 'unexpected' }).success).toBe(false)
    expect(z.toJSONSchema(input, { io: 'input' }).additionalProperties).toBe(false)
    expect(z.toJSONSchema(output).additionalProperties).toBe(false)
  })

  it.each(C.LicenseTypeSchema.options)('checks %s on all three public asset outputs', licenseType => {
    const { id, code, title, whySaved, mediaType, origin, spaceType, status, useTags, styleTags } = asset
    const summary = { id, code, title, whySaved, mediaType, origin, spaceType, status, useTags, styleTags, licenseType }
    const allowed = licenseType !== 'CONFIDENTIAL'
    expect(C.McpSearchAssetsOutputSchema.safeParse({ items: [summary], nextCursor: null }).success).toBe(allowed)
    expect(C.McpGetAssetOutputSchema.safeParse({
      asset: { ...asset, licenseType }, markdown: 'body',
    }).success).toBe(allowed)
    expect(C.McpGetTechniqueOutputSchema.safeParse({
      technique, relations: [], demoAsset: summary,
    }).success).toBe(allowed)
  })

  it('cannot publish, choose a space ID, or bypass capture checks', () => {
    const { input, output } = C.MCP_TOOL_SCHEMAS.submit_draft
    const [request, response] = samples.submit_draft
    expect(input.parse(request)).toMatchObject({
      spaceType: 'PERSONAL_DRAFT', annotations: [{ ...whole, state: 'AI' }],
    })
    expect(input.safeParse({}).success).toBe(false)
    for (const patch of [{ spaceType: 'TEAM_PUBLIC' }, { spaceType: 'PROJECT_SPACE' }, { spaceId: id }]) {
      expect(input.safeParse({ ...request, ...patch }).success).toBe(false)
      expect(output.safeParse({ ...response, ...patch }).success).toBe(false)
    }
    expect(C.McpListInboxOutputSchema.safeParse({ items: [asset], nextCursor: null }).success).toBe(false)
    expect(C.McpGetAssetOutputSchema.safeParse({
      asset: { ...asset, status: 'ARCHIVED' }, markdown: 'body',
    }).success).toBe(false)
  })

  it.each(['submit_draft', 'suggest_annotations'] as const)('%s can only add valid AI suggestions', name => {
    const { input, output } = C.MCP_TOOL_SCHEMAS[name]
    const [request, response] = samples[name]
    expect(input.parse(request).annotations?.[0]?.state).toBe('AI')
    for (const patch of [{ state: 'CONFIRMED' }, { id }, { scopeType: 'TIME_RANGE' }, { endMs: 1 }]) {
      expect(input.safeParse({ ...request, annotations: [{ ...whole, ...patch }] }).success).toBe(false)
    }
    const confirmed = { ...annotation, state: 'CONFIRMED' }
    expect(output.safeParse({ ...response, annotations: [confirmed] }).success).toBe(false)
  })

  it('requires an idempotency key and derives MCP citation provenance', () => {
    const { input } = C.MCP_TOOL_SCHEMAS.record_citation
    const [request] = samples.record_citation
    expect(input.parse(request).source).toBe('MCP_AGENT')
    expect(input.safeParse({ assetId: id }).success).toBe(false)
    expect(input.safeParse({ ...request, source: 'WEB_COPY' }).success).toBe(false)
    expect(input.safeParse({ ...request, grantId: id }).success).toBe(false)
  })
})

describe('credentials, settings and invalidation events', () => {
  const user = {
    id: 'member', name: 'Member', email: 'member@example.org', role: 'MEMBER',
    status: 'ACTIVE', locale: 'en', ...timestamps,
  }
  const invite = {
    id, role: 'MEMBER', name: null, email: null, createdBy: 'admin', createdAt: now,
    expiresAt: now, revokedAt: null, usedAt: null, acceptedUserId: null,
  }
  const grant = {
    id, userId: 'member', clientId: 'app', clientName: 'Example', scopes: ['glim:read'],
    allowConfidentialRead: false, expiresAt: null, lastUsedAt: null, revokedAt: null, createdAt: now,
  }
  const identity = { id, userId: 'member', provider: 'oidc', subject: 'example', createdAt: now }
  const ai = {
    mode: 'DISABLED', model: null, endpoint: null, hasApiKey: false, maxFrames: 9, minConfidence: 0.65,
  }
  const instance = {
    appName: 'Glim', defaultLocale: 'zh-CN', storageDriver: 'local', aiEngine: ai,
    sandboxEnabled: false, webhookEnabled: false, webhookProvider: null,
  }

  it('reserves one-time paths for create responses and requires ten-character passwords', () => {
    expect(C.INVITE_DEFAULT_TTL_HOURS).toBe(72)
    expect(C.PASSWORD_RESET_DEFAULT_TTL_MINUTES).toBe(30)
    expect(C.PASSWORD_MIN_LENGTH).toBe(10)
    const link = { invitePath: '/invite/once', expiresAt: now }
    const reset = { resetPath: '/reset-password/once', expiresAt: now }
    expect(C.CreateInviteResponseSchema.parse(link)).toEqual(link)
    expect(C.CreatePasswordResetResponseSchema.parse(reset)).toEqual(reset)
    expect(C.CreateInviteResponseSchema.safeParse({ ...link, token: 'once' }).success).toBe(false)
    expect(C.UserInviteDtoSchema.safeParse({ ...invite, ...link }).success).toBe(false)
    for (const length of [9, 10]) {
      const credentials = { token: 'once', password: 'x'.repeat(length) }
      const accept = { ...credentials, name: user.name, email: user.email }
      expect(C.AcceptInviteRequestSchema.safeParse(accept).success).toBe(length === 10)
      expect(C.ConsumePasswordResetRequestSchema.safeParse(credentials).success).toBe(length === 10)
    }
  })

  it.each([
    ['user', C.UserDtoSchema, user, ['password', 'passwordHash']],
    ['invite', C.UserInviteDtoSchema, invite, ['token', 'tokenHash', 'invitePath']],
    ['grant', C.AgentGrantDtoSchema, grant, ['token', 'accessToken', 'refreshToken', 'clientSecret']],
    ['identity', C.ExternalIdentityDtoSchema, identity, ['accessToken', 'idToken', 'refreshToken']],
    ['AI', C.AiEngineSettingsDtoSchema, ai, ['apiKey', 'encryptedApiKey']],
    ['instance', C.InstanceSettingsDtoSchema, instance, ['webhookSecret', 'masterEncryptionKey']],
  ] as const)('rejects secret fields on the %s read DTO', (_, schema, clean, forbidden) => {
    expect(schema.parse(clean)).toEqual(clean)
    for (const field of forbidden) {
      expect(schema.shape).not.toHaveProperty(field)
      expect(schema.safeParse({ ...clean, [field]: 'unexpected' }).success).toBe(false)
    }
  })

  it('limits connectivity tests to configured modes, valid models and a write-only key', () => {
    const input = { mode: 'CLOUD_API', endpoint: 'https://example.org/v1', model: 'vision' }
    const request = C.TestAiEngineConnectionRequestSchema
    expect(request.parse(input)).toEqual(input)
    for (const change of [{ mode: 'DISABLED' }, { model: ' ' }, { apiKey: 'key\r\nx' },
      { endpoint: 'https://user:pass@example.org' }, { endpoint: 'https://example.org?key=private' }]) {
      expect(request.safeParse({ ...input, ...change }).success).toBe(false)
    }
    const result = { ok: true, status: 200, latencyMs: 14 }
    expect(C.TestAiEngineConnectionResponseSchema.parse(result)).toEqual(result)
    for (const key of ['apiKey', 'headers', 'body']) {
      expect(C.TestAiEngineConnectionResponseSchema.safeParse({ ...result, [key]: 'x' }).success).toBe(false)
    }
  })

  it('keeps the AI key write-only and rejects invalid or credential-bearing base URLs', () => {
    const update = C.UpdateAiEngineSettingsRequestSchema
    for (const apiKey of ['example', null]) {
      expect(update.parse({ apiKey })).toEqual({ apiKey })
    }
    const aiEngine = { ...ai, apiKey: 'unexpected' }
    expect(C.InstanceSettingsDtoSchema.safeParse({ ...instance, aiEngine }).success).toBe(false)
    for (const endpoint of ['invalid', 'https://user:pass@example.org', 'https://example.org?key=value']) {
      expect(update.safeParse({ endpoint }).success).toBe(false)
      expect(C.AiEngineSettingsDtoSchema.safeParse({ ...ai, endpoint }).success).toBe(false)
    }
    expect(update.safeParse({ endpoint: 'https://example.org/v1' }).success).toBe(true)
  })

  it('only accepts allowlisted fields on audit and SSE payloads', () => {
    const audit = {
      requestId: 'request-1', action: 'MCP_TOOL_CALL', actorType: 'mcp', actorUserId: 'member',
      grantId: id, tool: 'get_asset', outcome: 'DENIED', errorCode: 'GRANT_REVOKED',
    }
    const event = { id, type: 'GRANT_REVOKED', resourceId: id, occurredAt: now }
    expect(C.AuditEventInputSchema.parse(audit)).toEqual(audit)
    const details = { filtered: 1, reasons: ['revoked'], context: { retried: false, result: null } }
    const log = { ...audit, details, id, createdAt: now }
    expect(C.AuditEventInputSchema.parse({ ...audit, details }).details).toEqual(details)
    expect(C.AuditLogDtoSchema.parse(log)).toEqual(log)
    for (const profile of [{ actorName: 'Contributor', actorEmail: 'u@example.org' }, { actorName: null, actorEmail: null }]) {
      expect(C.AuditLogDtoSchema.parse({ ...log, ...profile })).toMatchObject(profile)
      expect(C.AuditEventInputSchema.safeParse({ ...audit, ...profile }).success).toBe(false)
    }
    for (const invalid of [null, [], 'raw', { nested: { value: 1n } }]) {
      expect(C.AuditEventInputSchema.safeParse({ ...audit, details: invalid }).success).toBe(false)
      expect(C.AuditLogDtoSchema.safeParse({ ...log, details: invalid }).success).toBe(false)
    }
    expect(C.DomainEventSchema.parse(event)).toEqual(event)
    for (const payload of [{ token: 'unexpected' }, { apiKey: 'unexpected' }, { password: 'unexpected' }]) {
      expect(C.AuditEventInputSchema.safeParse({ ...audit, metadata: payload }).success).toBe(false)
      expect(C.DomainEventSchema.safeParse({ ...event, payload }).success).toBe(false)
    }
  })

  it('allows universal AI-deliverable capture specs on any media while keeping motion timing fields UI_MOTION-only', () => {
    const universal = { specPoints: ['45° soft key light'], askAi: 'Keep soft directional key light', keepTiming: true, captureRangeMs: { startMs: 400, endMs: 2200 } }
    expect(C.CreateAssetRequestSchema.safeParse({ sourceUrl: 'https://example.org/shot', mediaType: 'VIDEO', motionParams: universal }).success).toBe(true)
    expect(C.CreateAssetRequestSchema.safeParse({ sourceUrl: 'https://example.org/pic', mediaType: 'IMAGE', motionParams: { specPoints: ['16:9'], askAi: 'Clean framing' } }).success).toBe(true)
    expect(C.CreateAssetRequestSchema.safeParse({ sourceUrl: 'https://example.org/shot', mediaType: 'VIDEO', motionParams: { durationMs: 300 } }).success).toBe(false)
    expect(C.CaptureRangeSchema.safeParse({ startMs: 1200, endMs: 1200 }).success).toBe(false)
  })

  it('validates taxonomy curation, confusable relations, and proposal segment boundaries', () => {
    expect(C.ProposeTechniqueRequestSchema.safeParse({
      domainId: id, nameZh: '微阻尼弹簧', demoAssetId: id, sourceAssetId: id, segmentStartMs: 200, segmentEndMs: 1400,
    }).success).toBe(true)
    expect(C.ProposeTechniqueRequestSchema.safeParse({
      domainId: id, nameZh: '微阻尼弹簧', segmentStartMs: 1400, segmentEndMs: 200,
    }).success).toBe(false)
    expect(C.UpdateTechniqueRequestSchema.safeParse({}).success).toBe(false)
    expect(C.UpdateTechniqueRequestSchema.safeParse({
      aliasesZh: ['微弹'], confusableRelations: [{ relatedTechniqueId: techniqueId, comparisonNoteZh: '阻尼更高' }],
    }).success).toBe(true)
    expect(C.ConfusableRelationInputSchema.safeParse({ relatedTechniqueId: techniqueId }).success).toBe(false)
    expect(C.SetTechniqueDemoRequestSchema.safeParse({ assetId: null }).success).toBe(true)
  })
})
