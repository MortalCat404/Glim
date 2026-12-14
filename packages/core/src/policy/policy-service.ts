import {
  MCP_TOOL_SCOPES, MediaVariantSchema, PolicyCapabilitiesSchema, PolicyDecisionSchema,
  type ActorContext, type AssetPolicyTarget, type ErrorCode, type LicenseType,
  type McpActorContext, type McpToolName, type MediaVariant, type PolicyCapabilities, type PolicyDecision,
  type PolicyDenyReason, type SpaceType, type WebActorContext,
} from '@glim/contracts'
import { actorDenial, canSendAssetToCloudAI, effectiveSpace } from './rules.js'

export type PolicyCheck = { allowed: true } | { allowed: false; code: ErrorCode }
type Denial = PolicyDenyReason['code']
type Permissions = Record<keyof PolicyCapabilities, true | Denial>
const capabilityNames = PolicyCapabilitiesSchema.keyof().options

function hasWebSpaceAccess(actor: WebActorContext, asset: AssetPolicyTarget, space: SpaceType) {
  switch (space) {
    case 'TEAM_PUBLIC': return true
    case 'PERSONAL_DRAFT': return asset.ownerId === actor.userId
    case 'PROJECT_SPACE': return asset.spaceId !== null && actor.projectSpaceIds.includes(asset.spaceId)
    default: return false
  }
}

function canCurate(actor: ActorContext) {
  return actor.type === 'web' && actor.status === 'ACTIVE' &&
    (actor.role === 'CURATOR' || actor.role === 'ADMIN')
}

// Remote MCP sends output to external LLM clients. In the MVP even a grant
// with allowConfidentialRead cannot expose confidential content or tombstones.
function mcpAssetDenial(actor: McpActorContext, asset: AssetPolicyTarget, space: SpaceType): Denial | undefined {
  if (asset.licenseType === 'CONFIDENTIAL') return 'CONFIDENTIAL_BLOCKED'
  if (space === 'TEAM_PUBLIC') return actor.scopes.includes('glim:read') ? undefined : 'INSUFFICIENT_SCOPE'
  if (space !== 'PERSONAL_DRAFT' || asset.ownerId !== actor.userId) return 'FORBIDDEN'
  return actor.scopes.includes('glim:inbox:write') ? undefined : 'INSUFFICIENT_SCOPE'
}

export class PolicyService {
  evaluateAsset(actor: ActorContext, asset: AssetPolicyTarget, now = new Date()): PolicyDecision {
    const space = effectiveSpace(asset, now)
    const confidential = asset.licenseType === 'CONFIDENTIAL'

    // A single denial applies to the entire decision. Otherwise each capability
    // carries its own reason so that a denied flag can never lose its code.
    function decision(permissions: Permissions | Denial, canViewTombstone = false): PolicyDecision {
      const capabilities: Partial<PolicyCapabilities> = {}
      const denyReasons: PolicyDenyReason[] = []
      for (const capability of capabilityNames) {
        const result = typeof permissions === 'string' ? permissions : permissions[capability]
        capabilities[capability] = result === true
        if (result !== true) denyReasons.push({ capability, code: result })
      }
      return PolicyDecisionSchema.parse({
        capabilities, denyReasons, canViewTombstone, effectiveSpaceType: space,
        requiresInspirationGuardrail: asset.licenseType === 'EXTERNAL_INSPIRATION',
      })
    }

    const invalid = actorDenial(actor, now)
    if (invalid) return decision(invalid)
    if (actor.type === 'web') {
      if (!hasWebSpaceAccess(actor, asset, space)) return decision('FORBIDDEN')
    } else {
      const denial = mcpAssetDenial(actor, asset, space)
      if (denial) return decision(denial)
    }

    if (asset.status !== 'ACTIVE') {
      // An inbox grant does not grant access to archived draft IDs.
      return asset.status === 'ARCHIVED' && (actor.type === 'web' || space === 'TEAM_PUBLIC')
        ? decision('ASSET_ARCHIVED', true)
        : decision('FORBIDDEN')
    }

    const edit = actor.type === 'web'
      ? asset.ownerId === actor.userId || (space !== 'PERSONAL_DRAFT' && canCurate(actor)) || 'INSUFFICIENT_ROLE'
      : 'FORBIDDEN'
    const restricted = confidential ? 'CONFIDENTIAL_BLOCKED' : 'FORBIDDEN'
    return decision({
      canView: true,
      canReadMedia: true,
      canEdit: edit,
      canArchive: edit,
      canExportPrompt: (!confidential && (actor.type === 'web' || space === 'TEAM_PUBLIC')) || restricted,
      canReadViaAgent: (actor.type === 'mcp' || (space === 'TEAM_PUBLIC' && !confidential)) || restricted,
      canSendToCloudAI: canSendAssetToCloudAI(asset, now) || restricted,
    })
  }

  canSendAssetToCloudAI(asset: AssetPolicyTarget, now = new Date()): boolean {
    return canSendAssetToCloudAI(asset, now)
  }

  canInvokeMcpTool(actor: ActorContext, tool: McpToolName, now = new Date()): PolicyCheck {
    const invalid = actorDenial(actor, now)
    if (invalid) return { allowed: false, code: invalid }
    if (actor.type !== 'mcp') return { allowed: false, code: 'FORBIDDEN' }
    return actor.scopes.includes(MCP_TOOL_SCOPES[tool])
      ? { allowed: true }
      : { allowed: false, code: 'INSUFFICIENT_SCOPE' }
  }

  canCiteAsset(actor: ActorContext, asset: AssetPolicyTarget, now = new Date()): PolicyCheck {
    if (actor.type === 'web') {
      const decision = this.evaluateAsset(actor, asset, now)
      if (decision.capabilities.canView) return { allowed: true }
      const denial = decision.denyReasons.find(reason => reason.capability === 'canView')
      return { allowed: false, code: denial?.code ?? 'FORBIDDEN' }
    }

    // Citation is a separate scope and does not imply permission to read.
    const tool = this.canInvokeMcpTool(actor, 'record_citation', now)
    if (!tool.allowed) return tool
    if (asset.licenseType === 'CONFIDENTIAL') return { allowed: false, code: 'CONFIDENTIAL_BLOCKED' }
    if (effectiveSpace(asset, now) !== 'TEAM_PUBLIC') return { allowed: false, code: 'FORBIDDEN' }
    if (asset.status !== 'ACTIVE') {
      const showArchive = this.evaluateAsset(actor, asset, now).canViewTombstone
      return { allowed: false, code: showArchive ? 'ASSET_ARCHIVED' : 'FORBIDDEN' }
    }
    return { allowed: true }
  }

  canUseMcpInboxOnAsset(actor: ActorContext, asset: AssetPolicyTarget, now = new Date()): PolicyCheck {
    const tool = this.canInvokeMcpTool(actor, 'suggest_annotations', now)
    if (!tool.allowed) return tool
    if (asset.licenseType === 'CONFIDENTIAL') return { allowed: false, code: 'CONFIDENTIAL_BLOCKED' }
    return asset.status === 'ACTIVE' && effectiveSpace(asset, now) === 'PERSONAL_DRAFT' &&
      asset.ownerId === actor.userId ? { allowed: true } : { allowed: false, code: 'FORBIDDEN' }
  }

  canSubmitMcpDraft(actor: ActorContext, licenseType: LicenseType, now = new Date()): PolicyCheck {
    const tool = this.canInvokeMcpTool(actor, 'submit_draft', now)
    if (!tool.allowed) return tool
    return licenseType === 'CONFIDENTIAL'
      ? { allowed: false, code: 'CONFIDENTIAL_BLOCKED' }
      : { allowed: true }
  }

  canEditOtherAnnotations(actor: ActorContext): boolean {
    return canCurate(actor)
  }

  canManageTaxonomy(actor: ActorContext): boolean {
    return canCurate(actor)
  }

  canManageAdmin(actor: ActorContext): boolean {
    return actor.type === 'web' && actor.status === 'ACTIVE' && actor.role === 'ADMIN'
  }

  getMediaCacheControl(asset: AssetPolicyTarget, variant: MediaVariant, now = new Date()):
    'private, no-cache' | 'private, no-store' {
    return asset.status === 'ACTIVE' && asset.licenseType !== 'CONFIDENTIAL' &&
      effectiveSpace(asset, now) === 'TEAM_PUBLIC' &&
      variant !== 'original' && MediaVariantSchema.options.includes(variant)
      ? 'private, no-cache' : 'private, no-store'
  }
}

export function createPolicyService(): PolicyService {
  return new PolicyService()
}

export const policyService = createPolicyService()
