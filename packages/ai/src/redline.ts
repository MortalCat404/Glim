import { policyService } from '@glim/core/policy'
import { assets, spaces, systemSettings, type GlimDbOrTx, type GlimTx } from '@glim/db'
import { eq } from 'drizzle-orm'

export type SkipReason = 'CONFIDENTIAL_BLOCKED' | 'AI_ENGINE_DISABLED' | 'ASSET_NOT_ELIGIBLE'
export type EligibleAsset = Pick<typeof assets.$inferSelect, 'id' | 'ownerId' | 'status' | 'licenseType' |
  'spaceId' | 'spaceType' | 'mediaType' | 'currentVersion' | 'durationMs' | 'motionKind'>

function enabled(mode: unknown) {
  return mode === 'SELF_HOSTED' || mode === 'CLOUD_API'
}

// Hold the mode stable through the producer's enqueue and commit. On a fresh
// instance the absent row is disabled and no media policy join is necessary.
export async function lockAiEngineEnabled(tx: GlimTx) {
  const [setting] = await tx.select({ value: systemSettings.value }).from(systemSettings)
    .where(eq(systemSettings.key, 'AI_ENGINE_MODE')).for('share')
  return enabled(setting?.value)
}

export async function assertAssetAiEligible(db: GlimDbOrTx, assetId: string, expectedVersion?: number):
Promise<{ eligible: true; asset: EligibleAsset } | { eligible: false; reason: SkipReason }> {
  // One statement gives the asset, embargo and engine a single primary-DB snapshot.
  const [row] = await db.select({
    asset: {
      id: assets.id, ownerId: assets.ownerId, status: assets.status, licenseType: assets.licenseType,
      spaceType: assets.spaceType, spaceId: assets.spaceId, mediaType: assets.mediaType,
      currentVersion: assets.currentVersion, durationMs: assets.durationMs, motionKind: assets.motionKind,
    },
    embargo: spaces.embargoUntil, mode: systemSettings.value,
  }).from(assets).leftJoin(spaces, eq(assets.spaceId, spaces.id))
    .leftJoin(systemSettings, eq(systemSettings.key, 'AI_ENGINE_MODE')).where(eq(assets.id, assetId))
  if (!row || row.asset.status !== 'ACTIVE' ||
      (expectedVersion !== undefined && row.asset.currentVersion !== expectedVersion)) {
    return { eligible: false, reason: 'ASSET_NOT_ELIGIBLE' }
  }
  if (!enabled(row.mode)) {
    return { eligible: false, reason: 'AI_ENGINE_DISABLED' }
  }
  if (!policyService.canSendAssetToCloudAI({
    ...row.asset, spaceEmbargoUntil: row.embargo?.toISOString() ?? null,
  })) return { eligible: false, reason: 'CONFIDENTIAL_BLOCKED' }
  return { eligible: true, asset: row.asset }
}
