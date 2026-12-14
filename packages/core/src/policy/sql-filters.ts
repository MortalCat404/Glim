import type { ActorContext } from '@glim/contracts'
import { assets, spaces } from '@glim/db/schema'
import { inArray, sql, type SQL } from 'drizzle-orm'
import { actorDenial } from './rules.js'

// All predicates target the outer assets table. No JOIN is required, and an
// absent space, a null embargo, or an invalid clock never releases a project.
// PostgreSQL stores microseconds. Resolve the instant at the same millisecond
// precision as Date.parse and the timestamp read through Drizzle.
function effectiveTeam(now: Date): SQL {
  const publicSpace = sql`${assets.spaceType} = 'TEAM_PUBLIC'`
  if (!Number.isFinite(now.getTime())) return publicSpace
  return sql`(${publicSpace} OR (
    ${assets.spaceType} = 'PROJECT_SPACE' AND EXISTS (
      SELECT 1 FROM ${spaces}
      WHERE ${spaces.id} = ${assets.spaceId}
        AND isfinite(${spaces.embargoUntil})
        AND date_trunc('milliseconds', ${spaces.embargoUntil}) <= ${now.toISOString()}::timestamptz
    )
  ))`
}

function ownDraft(userId: string): SQL {
  return sql`(${assets.spaceType} = 'PERSONAL_DRAFT' AND ${assets.ownerId} = ${userId})`
}

export function buildMcpCatalogAssetsWhere(actor: ActorContext, now = new Date()): SQL {
  if (actor.type !== 'mcp' || actorDenial(actor, now) || !actor.scopes.includes('glim:read')) {
    return sql`FALSE`
  }
  return sql`(${assets.status} = 'ACTIVE' AND ${assets.licenseType} <> 'CONFIDENTIAL'
    AND ${effectiveTeam(now)})`
}

export function buildMcpInboxAssetsWhere(actor: ActorContext, now = new Date()): SQL {
  if (actor.type !== 'mcp' || actorDenial(actor, now) || !actor.scopes.includes('glim:inbox:write')) {
    return sql`FALSE`
  }
  return sql`(${assets.status} = 'ACTIVE' AND ${assets.licenseType} <> 'CONFIDENTIAL'
    AND ${ownDraft(actor.userId)})`
}

export function buildReadableAssetsWhere(actor: ActorContext, now = new Date()): SQL {
  if (actorDenial(actor, now)) return sql`FALSE`
  if (actor.type === 'mcp') {
    return sql`(${buildMcpCatalogAssetsWhere(actor, now)} OR ${buildMcpInboxAssetsWhere(actor, now)})`
  }

  // A UUID comparison would accept differently cased IDs that JS includes()
  // rejects. Compare the canonical text PostgreSQL returns for the asset.
  const member = actor.projectSpaceIds.length === 0 ? sql`FALSE` : sql`(
    ${assets.spaceType} = 'PROJECT_SPACE' AND ${inArray(sql`${assets.spaceId}::text`, actor.projectSpaceIds)}
  )`
  return sql`(${assets.status} = 'ACTIVE' AND (
    ${effectiveTeam(now)} OR ${ownDraft(actor.userId)} OR ${member}
  ))`
}
