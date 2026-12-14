import { randomUUID } from 'node:crypto'
import {
  AssetStatusSchema, LicenseTypeSchema, McpToolNameSchema, MediaVariantSchema,
  PolicyDecisionSchema, UserRoleSchema, UserStatusSchema,
  type ActorContext, type AssetPolicyTarget, type McpActorContext, type McpScope,
  type McpToolName, type PolicyCapabilities, type WebActorContext,
} from '@glim/contracts'
import {
  buildMcpCatalogAssetsWhere, buildMcpInboxAssetsWhere, buildReadableAssetsWhere,
  canSendAssetToCloudAI, createPolicyService,
} from '@glim/core/policy'
import { assets, createDb, spaceMembers, spaces, users } from '@glim/db'
import { and, inArray, sql, type SQL } from 'drizzle-orm'
import { PgDialect } from 'drizzle-orm/pg-core'
import { describe, expect, it } from 'vitest'

const policy = createPolicyService()
const now = new Date('2026-12-01T12:00:00.000Z')
const before = new Date(now.getTime() - 1).toISOString()
const after = new Date(now.getTime() + 1).toISOString()
const sameMillisecond = '2026-12-01T12:00:00.000999Z'
const memberSpace = randomUUID()
const otherSpace = randomUUID()
const web: WebActorContext = {
  type: 'web', userId: 'self', role: 'MEMBER', status: 'ACTIVE', projectSpaceIds: [memberSpace],
}
const mcp: McpActorContext = {
  ...web, type: 'mcp', role: 'ADMIN', grantId: randomUUID(), grantRevoked: false,
  grantExpiresAt: null, scopes: ['glim:read', 'glim:cite', 'glim:inbox:write'],
  allowConfidentialRead: true,
}
const team: AssetPolicyTarget = {
  id: randomUUID(), ownerId: 'self', spaceType: 'TEAM_PUBLIC', spaceId: null,
  spaceEmbargoUntil: null, licenseType: 'INTERNAL_ORIGINAL', status: 'ACTIVE',
}

const scopeSets: McpScope[][] = [
  [], ['glim:read'], ['glim:cite'], ['glim:inbox:write'],
  ['glim:read', 'glim:cite'], ['glim:read', 'glim:inbox:write'],
  ['glim:cite', 'glim:inbox:write'], ['glim:read', 'glim:cite', 'glim:inbox:write'],
]
const grants = [
  { grantRevoked: false, grantExpiresAt: after, denial: undefined },
  { grantRevoked: true, grantExpiresAt: null, denial: 'GRANT_REVOKED' },
  { grantRevoked: false, grantExpiresAt: before, denial: 'GRANT_EXPIRED' },
  { grantRevoked: false, grantExpiresAt: 'invalid-date', denial: 'GRANT_EXPIRED' },
] as const

function* actorCases() {
  for (const status of UserStatusSchema.options) {
    const disabled = status === 'DISABLED' ? 'ACCOUNT_DISABLED' : undefined
    for (const role of UserRoleSchema.options) {
      yield { actor: { ...web, status, role }, denial: disabled }
    }
    for (const { denial, ...grant } of grants) {
      for (const scopes of scopeSets) {
        for (const allowConfidentialRead of [false, true]) {
          yield {
            actor: { ...mcp, status, scopes, allowConfidentialRead, ...grant },
            denial: disabled ?? denial,
          }
        }
      }
    }
  }
}

// Membership and release are fixture facts, independent of the service's date logic.
const placements = [
  { spaceType: 'TEAM_PUBLIC', spaceId: null, spaceEmbargoUntil: null, access: 'public' },
  { spaceType: 'PERSONAL_DRAFT', spaceId: null, spaceEmbargoUntil: null, access: 'owner' },
  { spaceType: 'PROJECT_SPACE', spaceId: memberSpace, spaceEmbargoUntil: after, access: 'member' },
  { spaceType: 'PROJECT_SPACE', spaceId: otherSpace, spaceEmbargoUntil: after, access: 'none' },
  { spaceType: 'PROJECT_SPACE', spaceId: randomUUID(), spaceEmbargoUntil: before, access: 'public' },
] as const

function* assetCases() {
  for (const ownerId of ['self', 'other']) {
    for (const { access, ...placement } of placements) {
      for (const licenseType of LicenseTypeSchema.options) {
        for (const status of AssetStatusSchema.options) {
          yield { asset: { ...team, ...placement, status, licenseType, ownerId }, access }
        }
      }
    }
  }
}

describe('full authorization matrix', () => {
  it.each([['web', 480], ['mcp', 10_240]] as const)('%s checks all %i decisions', (kind, count) => {
    let cells = 0
    for (const { actor, denial } of actorCases()) {
      if (actor.type !== kind) continue
      for (const { asset, access } of assetCases()) {
        const self = asset.ownerId === actor.userId
        const publicSpace = access === 'public'
        const ownDraft = access === 'owner' && self
        const active = asset.status === 'ACTIVE'
        const shareable = asset.licenseType !== 'CONFIDENTIAL'
        const webAccess = actor.type === 'web' && (publicSpace || ownDraft || access === 'member')
        const catalog = actor.type === 'mcp' && actor.scopes.includes('glim:read') && publicSpace && shareable
        const inbox = actor.type === 'mcp' && actor.scopes.includes('glim:inbox:write') && ownDraft && shareable
        const view = !denial && active && (webAccess || catalog || inbox)
        const edit = view && webAccess && (self || actor.role !== 'MEMBER')
        const capabilities: PolicyCapabilities = {
          canView: view, canReadMedia: view, canEdit: edit, canArchive: edit,
          canExportPrompt: view && shareable && !inbox,
          canReadViaAgent: view && shareable && (publicSpace || inbox),
          canSendToCloudAI: view && shareable && (publicSpace || ownDraft),
        }
        const tombstone = !denial && !active && (webAccess || catalog)
        const decision = policy.evaluateAsset(actor, asset, now)
        const context = JSON.stringify({ actor, asset })
        const { denyReasons, ...parsed } = PolicyDecisionSchema.parse(decision)
        expect(parsed, context).toEqual({
          capabilities, canViewTombstone: tombstone,
          effectiveSpaceType: publicSpace ? 'TEAM_PUBLIC' : asset.spaceType,
          requiresInspirationGuardrail: asset.licenseType === 'EXTERNAL_INSPIRATION',
        })
        const denied = Object.keys(capabilities).filter(key => !capabilities[key as keyof PolicyCapabilities])
        expect(denyReasons.map(reason => reason.capability).sort(), context).toEqual(denied.sort())
        const commonCode = denial ?? (tombstone ? 'ASSET_ARCHIVED'
          : actor.type === 'mcp' && !shareable ? 'CONFIDENTIAL_BLOCKED' : undefined)
        if (commonCode) {
          expect(new Set(denyReasons.map(reason => reason.code)), context).toEqual(new Set([commonCode]))
        } else {
          expect(denyReasons.some(reason => reason.code === 'ASSET_ARCHIVED'), context).toBe(false)
        }
        const canCite = actor.type === 'web' ? view
          : !denial && active && shareable && publicSpace && actor.scopes.includes('glim:cite')
        expect(policy.canCiteAsset(actor, asset, now).allowed, context).toBe(canCite)
        expect(policy.canUseMcpInboxOnAsset(actor, asset, now).allowed, context).toBe(view && inbox)
        cells++
      }
    }
    expect(cells).toBe(count)
  }, 30_000)

  it('checks every tool, draft license and governance action for every actor', () => {
    const required: Record<McpToolName, McpScope> = {
      get_asset: 'glim:read', search_assets: 'glim:read', get_technique: 'glim:read',
      search_techniques: 'glim:read', list_taxonomy: 'glim:read', compose_reference_prompt: 'glim:read',
      record_citation: 'glim:cite', submit_draft: 'glim:inbox:write',
      list_inbox: 'glim:inbox:write', suggest_annotations: 'glim:inbox:write',
    }
    let invocations = 0
    for (const { actor, denial } of actorCases()) {
      for (const tool of McpToolNameSchema.options) {
        const code = denial ?? (actor.type === 'web' ? 'FORBIDDEN'
          : actor.scopes.includes(required[tool]) ? undefined : 'INSUFFICIENT_SCOPE')
        expect(policy.canInvokeMcpTool(actor, tool, now)).toEqual(
          code ? { allowed: false, code } : { allowed: true },
        )
        invocations++
      }
      for (const license of LicenseTypeSchema.options) {
        const allowed = !denial && actor.type === 'mcp' &&
          actor.scopes.includes('glim:inbox:write') && license !== 'CONFIDENTIAL'
        expect(policy.canSubmitMcpDraft(actor, license, now).allowed).toBe(allowed)
      }
      const privileged = actor.type === 'web' && !denial && actor.role !== 'MEMBER'
      expect(policy.canEditOtherAnnotations(actor)).toBe(privileged)
      expect(policy.canManageTaxonomy(actor)).toBe(privileged)
      expect(policy.canManageAdmin(actor)).toBe(privileged && actor.role === 'ADMIN')
    }
    expect(invocations).toBe(1_340)
  })
})

describe('boundaries and worker rechecks', () => {
  it('expires the grant and releases the project exactly at the same instant', () => {
    const actor = { ...mcp, grantExpiresAt: now.toISOString() }
    const asset = { ...team, spaceType: 'PROJECT_SPACE', spaceId: otherSpace,
      spaceEmbargoUntil: now.toISOString() } as const
    expect(policy.canInvokeMcpTool(actor, 'get_asset', now)).toEqual({ allowed: false, code: 'GRANT_EXPIRED' })
    expect(policy.evaluateAsset(actor, asset, now).capabilities.canView).toBe(false)
    expect(policy.evaluateAsset(web, asset, now).capabilities.canView).toBe(true)
    expect(policy.evaluateAsset(mcp, asset, now).capabilities.canView).toBe(true)
    expect(policy.canSendAssetToCloudAI(asset, now)).toBe(true)
    expect(policy.canSendAssetToCloudAI({ ...asset, spaceEmbargoUntil: sameMillisecond }, now)).toBe(true)
    for (const invalid of [null, 'bad-date', '2026-02-30T00:00:00Z']) {
      const closed = { ...asset, spaceId: null, spaceEmbargoUntil: invalid }
      expect(policy.evaluateAsset(web, closed, now).capabilities.canView).toBe(false)
      expect(policy.canSendAssetToCloudAI(closed, now)).toBe(false)
    }
    expect(policy.canInvokeMcpTool({ ...mcp, grantExpiresAt: '2027-02-30T00:00:00Z' }, 'get_asset', now))
      .toEqual({ allowed: false, code: 'GRANT_EXPIRED' })
  })

  it('never accepts the confidential MCP override, including draft submission', () => {
    const confidential = { ...team, licenseType: 'CONFIDENTIAL' } as const
    const block = { allowed: false, code: 'CONFIDENTIAL_BLOCKED' }
    expect(policy.canCiteAsset(mcp, confidential, now)).toEqual(block)
    expect(policy.canSubmitMcpDraft(mcp, 'CONFIDENTIAL', now)).toEqual(block)
    expect(policy.canUseMcpInboxOnAsset(mcp, { ...confidential, spaceType: 'PERSONAL_DRAFT' }, now))
      .toEqual(block)
  })

  it('re-evaluates the latest asset at each of four cloud AI checkpoints', () => {
    const changes: Partial<AssetPolicyTarget>[] = [
      { licenseType: 'CONFIDENTIAL' }, { status: 'ARCHIVED' },
      { spaceType: 'PROJECT_SPACE', spaceId: memberSpace, spaceEmbargoUntil: after },
    ]
    for (const change of changes) {
      for (let transition = 0; transition <= 4; transition++) {
        for (let checkpoint = 0; checkpoint < 4; checkpoint++) {
          const snapshot = checkpoint < transition ? team : { ...team, ...change }
          expect(canSendAssetToCloudAI(snapshot, now)).toBe(checkpoint < transition)
          expect(policy.canSendAssetToCloudAI(snapshot, now)).toBe(checkpoint < transition)
        }
      }
    }
  })

  it('allows revalidation only for active public non-confidential derivatives', () => {
    for (const { asset, access } of assetCases()) {
      const eligible = asset.status === 'ACTIVE' && asset.licenseType !== 'CONFIDENTIAL'
      expect(policy.canSendAssetToCloudAI(asset, now)).toBe(eligible && ['public', 'owner'].includes(access))
      for (const variant of MediaVariantSchema.options) {
        const cacheable = eligible && access === 'public' && variant !== 'original'
        expect(policy.getMediaCacheControl(asset, variant, now))
          .toBe(cacheable ? 'private, no-cache' : 'private, no-store')
      }
    }
  })
})

const filters = {
  readable: buildReadableAssetsWhere, catalog: buildMcpCatalogAssetsWhere, inbox: buildMcpInboxAssetsWhere,
}

it('binds SQL parameters, correlates the embargo and emits no empty membership list', () => {
  const dialect = new PgDialect()
  const outsider = { ...web, projectSpaceIds: [] }
  const query = dialect.sqlToQuery(buildReadableAssetsWhere(outsider, now))
  expect(query.sql).not.toMatch(/\bIN\s*\(\s*\)/i)
  expect(query.sql).toMatch(/EXISTS\s*\(\s*SELECT 1 FROM "spaces"/i)
  expect(query.sql).toContain('"spaces"."id" = "assets"."space_id"')
  expect(query.sql).toContain(`date_trunc('milliseconds', "spaces"."embargo_until")`)
  expect(query.params).toContain(outsider.userId)
  expect(query.params).toContain(now.toISOString())
  for (const { actor, denial } of actorCases()) {
    if (denial) expect(dialect.sqlToQuery(filters.readable(actor, now)).sql).toBe('FALSE')
    if (denial || actor.type === 'web' || !actor.scopes.includes('glim:read')) {
      expect(dialect.sqlToQuery(filters.catalog(actor, now)).sql).toBe('FALSE')
    }
    if (denial || actor.type === 'web' || !actor.scopes.includes('glim:inbox:write')) {
      expect(dialect.sqlToQuery(filters.inbox(actor, now)).sql).toBe('FALSE')
    }
  }
})

it.skipIf(process.env.DATABASE_URL === undefined)(
  'matches all three PostgreSQL predicates to policy decisions in a rolled-back transaction',
  async () => {
    const db = createDb()
    const rollback = new Error('rollback policy fixtures')
    const runId = randomUUID()
    const indefinite = randomUUID()
    const locations = [
      ...placements,
      { spaceType: 'PROJECT_SPACE', spaceId: indefinite, spaceEmbargoUntil: null },
      { spaceType: 'PROJECT_SPACE', spaceId: randomUUID(), spaceEmbargoUntil: now.toISOString() },
      { spaceType: 'PROJECT_SPACE', spaceId: randomUUID(), spaceEmbargoUntil: sameMillisecond },
    ] as const
    const webActors: WebActorContext[] = []
    const actors: ActorContext[] = []
    for (const { actor } of actorCases()) {
      if (actor.type === 'web') {
        for (const member of [false, true]) {
          webActors.push({
            ...actor, userId: `${runId}-${actor.status}-${actor.role}-${member}`,
            projectSpaceIds: member ? [memberSpace, indefinite] : [],
          })
        }
      } else {
        // Use the same project-member admin identity for both transports.
        actors.push({
          ...actor, userId: `${runId}-${actor.status}-ADMIN-true`,
          projectSpaceIds: [memberSpace, indefinite],
        })
      }
    }
    actors.push(...webActors)
    const fixtures: AssetPolicyTarget[] = []
    for (const ownerId of [`${runId}-ACTIVE-ADMIN-true`, `${runId}-ACTIVE-MEMBER-false`]) {
      for (const { spaceType, spaceId, spaceEmbargoUntil } of locations) {
        for (const licenseType of LicenseTypeSchema.options) {
          for (const status of AssetStatusSchema.options) {
            fixtures.push({ id: randomUUID(), ownerId, spaceType, spaceId, spaceEmbargoUntil, licenseType, status })
          }
        }
      }
    }
    const fixtureIds = inArray(assets.id, fixtures.map(asset => asset.id))
    try {
      await db.transaction(async tx => {
        await tx.insert(users).values(webActors.map(({ userId, role, status }) => ({
          id: userId, email: `${userId}@example.invalid`, name: 'Policy fixture', role, status,
          disabledAt: status === 'DISABLED' ? now : null,
        })))
        await tx.insert(spaces).values(locations.flatMap(location =>
          location.spaceId === null ? [] : [{
            id: location.spaceId, slug: `policy-${location.spaceId}`, name: 'Project fixture',
            type: location.spaceType,
            // Bind the ISO text directly so the sub-millisecond fixture survives insertion.
            embargoUntil: location.spaceEmbargoUntil ? sql`${location.spaceEmbargoUntil}::timestamptz` : null,
          }],
        ))
        await tx.insert(spaceMembers).values(webActors.flatMap(({ userId, projectSpaceIds }) =>
          projectSpaceIds.map(spaceId => ({ userId, spaceId })),
        ))
        await tx.insert(assets).values(fixtures.map(({ spaceEmbargoUntil, ...asset }) => ({
          ...asset, code: `A-${BigInt('0x' + asset.id.replaceAll('-', ''))}`, mediaType: 'IMAGE' as const,
          archivedAt: asset.status === 'ARCHIVED' ? now : null,
          archiveReason: asset.status === 'ARCHIVED' ? 'Policy fixture' : null,
        })))

        // Scope only the fixture population. The predicates themselves receive no JOIN.
        async function ids(where: SQL) {
          const rows = await tx.select({ id: assets.id }).from(assets).where(and(fixtureIds, where))
          return new Set(rows.map(row => row.id))
        }

        expect(fixtures).toHaveLength(128)
        expect(actors).toHaveLength(140)
        for (const actor of actors) {
          const expected = { readable: new Set<string>(), catalog: new Set<string>(), inbox: new Set<string>() }
          for (const asset of fixtures) {
            const decision = policy.evaluateAsset(actor, asset, now)
            if (!decision.capabilities.canView) continue
            expected.readable.add(asset.id)
            if (actor.type !== 'mcp') continue
            if (decision.effectiveSpaceType === 'TEAM_PUBLIC') expected.catalog.add(asset.id)
            if (decision.effectiveSpaceType === 'PERSONAL_DRAFT') expected.inbox.add(asset.id)
          }
          for (const name of ['readable', 'catalog', 'inbox'] as const) {
            expect(await ids(filters[name](actor, now)), JSON.stringify({ name, actor })).toEqual(expected[name])
          }
        }
        throw rollback
      }).catch(error => {
        if (error !== rollback) throw error
      })
      expect(await db.select({ id: assets.id }).from(assets).where(fixtureIds)).toEqual([])
    } finally {
      await db.$client.end()
    }
  },
  60_000,
)
