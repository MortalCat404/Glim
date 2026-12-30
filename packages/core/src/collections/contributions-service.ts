import { MyContributionsResponseSchema, type ActorContext, type MyContributionsResponse } from '@glim/contracts'
import { agentGrants, assets, citations, users, type GlimDbOrTx } from '@glim/db'
import { and, count, desc, eq, ne, sql } from 'drizzle-orm'
import { buildReadableAssetsWhere } from '../policy/index.js'
import { publicSource, ReferenceServiceError } from '../prompts/index.js'
import { galleryCardFields } from '../search/search-service.js'

export async function getMyContributions(db: GlimDbOrTx, actor: ActorContext,
  options: { sort?: 'citations' | 'newest' } = {}): Promise<MyContributionsResponse> {
  if (actor.type !== 'web' || actor.status !== 'ACTIVE') throw new ReferenceServiceError('FORBIDDEN')

  const owned = and(
    buildReadableAssetsWhere(actor),
    eq(assets.ownerId, actor.userId),
    eq(assets.status, 'ACTIVE'),
    ne(assets.origin, 'SEED'),
  )
  const published = ne(assets.spaceType, 'PERSONAL_DRAFT')
  const visible = and(owned, published)
  const draft = eq(assets.spaceType, 'PERSONAL_DRAFT')
  const cutoff = sql`now() - interval '7 days'`
  const order = options.sort === 'newest'
    ? [desc(assets.createdAt), desc(assets.id)]
    : [desc(assets.citationCount), desc(assets.updatedAt), desc(assets.id)]

  // Keep the two uncapped aggregates and both limited lists on one snapshot.
  return db.transaction(async tx => {
    const [assetCounts] = await tx.select({
      publishedCount: sql`count(*) filter (where ${published})`.mapWith(Number),
      inboxPendingCount: sql`count(*) filter (where ${draft})`.mapWith(Number),
      staleInboxCount: sql`count(*) filter (where ${draft} and ${assets.createdAt} < ${cutoff})`.mapWith(Number),
    }).from(assets).where(owned)
    const [citationCounts] = await tx.select({
      totalCitations: count(),
      weeklyCitations: sql`count(*) filter (where ${citations.createdAt} >= ${cutoff})`.mapWith(Number),
    }).from(citations).innerJoin(assets, eq(citations.assetId, assets.id)).where(visible)

    const cards = await tx.select({
      ...galleryCardFields, sourceUrl: assets.sourceUrl, sourceDomain: assets.sourceDomain, sha256: assets.sha256,
    }).from(assets).where(visible).orderBy(...order).limit(100)
    const feed = await tx.select({
      id: citations.id, assetId: assets.id, assetCode: assets.code, assetTitle: assets.title,
      actorName: users.name, agentClientName: agentGrants.clientName,
      source: citations.source, target: citations.target, createdAt: citations.createdAt,
    }).from(citations)
      .innerJoin(assets, eq(citations.assetId, assets.id))
      .innerJoin(users, eq(citations.userId, users.id))
      .leftJoin(agentGrants, and(eq(citations.grantId, agentGrants.id), eq(citations.userId, agentGrants.userId)))
      .where(visible).orderBy(desc(citations.createdAt), desc(citations.id)).limit(20)

    return MyContributionsResponseSchema.parse({
      stats: { ...assetCounts, ...citationCounts },
      assets: cards.map(row => ({
        ...row, sourceUrl: publicSource(row.sourceUrl),
        createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(),
      })),
      recentCitations: feed.map(row => ({
        ...row, createdAt: row.createdAt.toISOString(),
        // A display name can itself have been set to an email address.
        actorName: /\S@\S/.test(row.actorName) ? '…' : row.actorName,
      })),
    })
  }, { isolationLevel: 'repeatable read', accessMode: 'read only' })
}
