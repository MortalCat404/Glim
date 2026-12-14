import {
  AssetPolicyTargetSchema,
  type ActorContext, type AssetPolicyTarget, type PolicyDenyReason, type SpaceType,
} from '@glim/contracts'

// Date.parse alone normalizes some invalid calendar dates, such as February 30.
function timestamp(value: string): number {
  return AssetPolicyTargetSchema.shape.spaceEmbargoUntil.unwrap().safeParse(value).success
    ? Date.parse(value)
    : NaN
}

export function actorDenial(actor: ActorContext, now: Date): PolicyDenyReason['code'] | undefined {
  if (actor.status !== 'ACTIVE') return 'ACCOUNT_DISABLED'
  if (actor.type === 'web') return
  if (actor.type !== 'mcp') return 'FORBIDDEN'
  if (actor.grantRevoked) return 'GRANT_REVOKED'
  if (actor.grantExpiresAt !== null && !(timestamp(actor.grantExpiresAt) > now.getTime())) {
    return 'GRANT_EXPIRED'
  }
}

export function effectiveSpace(asset: AssetPolicyTarget, now: Date): SpaceType {
  if (asset.spaceType === 'PROJECT_SPACE' && asset.spaceEmbargoUntil !== null &&
      timestamp(asset.spaceEmbargoUntil) <= now.getTime()) {
    return 'TEAM_PUBLIC'
  }
  return asset.spaceType
}

export function canSendAssetToCloudAI(asset: AssetPolicyTarget, now = new Date()): boolean {
  return asset.status === 'ACTIVE' && asset.licenseType !== 'CONFIDENTIAL' &&
    effectiveSpace(asset, now) !== 'PROJECT_SPACE'
}
