import {
  MCP_TOOL_SCHEMAS, MCP_TOOL_SCOPES, McpSearchAssetsOutputSchema,
  McpToolNameSchema, type ErrorCode, type McpActorContext, type McpToolName,
} from '@glim/contracts'
import { auditService } from '@glim/core/audit'
import { getAssetDetailOrTombstone, recordCitation } from '@glim/core/collections'
import { createAsset, IngestError, listInbox, suggestAnnotationsForInbox, validateSourceUrlInput } from '@glim/core/ingest'
import { policyService } from '@glim/core/policy'
import { compileReferencePrompt, ReferenceServiceError } from '@glim/core/prompts'
import { searchAssets } from '@glim/core/search'
import { getTaxonomySnapshot, getTechniqueDetail, searchTechniques, TaxonomyError } from '@glim/core/taxonomy'
import { agentGrants, type GlimDb, type GlimTx } from '@glim/db'
import type { CallToolResult, Tool } from '@modelcontextprotocol/server'
import { and, eq, isNull, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { AuthConfig } from '../../config.js'

export interface McpDeps {
  db: GlimDb
  config: Pick<AuthConfig, 'appOrigin'>
  requestId: string
}

const descriptions: Record<McpToolName, string> = {
  search_assets: 'Search public team references / 搜索团队公开素材',
  get_asset: 'Read a reference and Markdown spec / 查看素材与 Markdown 规格',
  search_techniques: 'Find active techniques / 搜索有效技法',
  get_technique: 'Inspect relations and demo / 查看技法、易混项和示例',
  list_taxonomy: 'Load the controlled taxonomy / 读取受控技法词表',
  compose_reference_prompt: 'Compile a prompt with guardrails / 编译带使用限制的提示词',
  record_citation: 'Record one reference use idempotently / 幂等记录引用',
  submit_draft: 'Save a personal draft / 保存个人草稿',
  list_inbox: 'List your active drafts / 列出本人的有效草稿',
  suggest_annotations: 'Suggest AI annotations on your draft / 为本人草稿建议 AI 标注',
}

const annotations: Record<McpToolName, NonNullable<Tool['annotations']>> = {
  search_assets: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  get_asset: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  search_techniques: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  get_technique: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  list_taxonomy: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  compose_reference_prompt: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  record_citation: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  submit_draft: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  list_inbox: { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  suggest_annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
}

function jsonSchema(schema: z.ZodObject, io: 'input' | 'output'): Tool['inputSchema'] {
  // Keep local definitions for recursive motionParams.extra. Input defaults
  // must remain optional even though parsed outputs always contain them.
  const { $schema, ...json } = z.toJSONSchema(schema, { io, target: 'draft-7' })
  return { ...z.record(z.string(), z.json()).parse(json), type: 'object' }
}

export const tools: Tool[] = McpToolNameSchema.options.map(name => ({
  name, description: `${descriptions[name]} (${MCP_TOOL_SCOPES[name]})`,
  annotations: annotations[name],
  inputSchema: jsonSchema(MCP_TOOL_SCHEMAS[name].input, 'input'),
  outputSchema: jsonSchema(MCP_TOOL_SCHEMAS[name].output, 'output'),
}))

const summary = McpSearchAssetsOutputSchema.shape.items.element.strip()
type Call = {
  [K in McpToolName]: { name: K; input: z.output<typeof MCP_TOOL_SCHEMAS[K]['input']> }
}[McpToolName]

// Both callers use the permission-filtered MCP catalog. Released projects
// have effective team visibility even though their stored space never changes.
function catalogSummary(item: NonNullable<Awaited<ReturnType<typeof getTechniqueDetail>>['demoAsset']>) {
  return summary.parse(item.spaceType === 'PROJECT_SPACE' ? { ...item, spaceType: 'TEAM_PUBLIC' } : item)
}

async function execute(db: GlimTx, actor: McpActorContext, call: Call, appOrigin: string, requestId: string) {
  const { name, input } = call
  switch (name) {
    case 'search_assets': {
      const { items, nextCursor } = await searchAssets(db, actor, input)
      return { items: items.map(catalogSummary), nextCursor }
    }
    case 'get_asset': {
      const result = await getAssetDetailOrTombstone(db, actor, input.assetId, { appOrigin })
      if (result.kind !== 'asset' || result.markdownSpec === null) throw new ReferenceServiceError('NOT_FOUND')
      return { asset: result.asset, markdown: result.markdownSpec }
    }
    case 'search_techniques': return searchTechniques(db, input)
    case 'get_technique': {
      const result = await getTechniqueDetail(db, actor, input.techniqueId)
      const demoAsset = result.demoAsset ? catalogSummary(result.demoAsset) : null
      return {
        technique: { ...result.technique, demoAssetId: demoAsset?.id ?? null },
        relations: result.relations.map(({ target, ...relation }) => relation), demoAsset,
      }
    }
    case 'list_taxonomy': return getTaxonomySnapshot(db)
    case 'compose_reference_prompt': return compileReferencePrompt(db, actor, input, { appOrigin, requestId })
    case 'record_citation': {
      const citation = await recordCitation(db, actor, { ...input, source: 'MCP_AGENT' }, requestId)
      if (citation.grantId !== actor.grantId) throw new ReferenceServiceError('FORBIDDEN')
      return citation
    }
    case 'submit_draft': {
      const decision = policyService.canSubmitMcpDraft(actor, input.licenseType ?? 'INTERNAL_ORIGINAL')
      if (!decision.allowed) throw new IngestError(decision.code, 403)
      const { asset } = await createAsset(db, actor, { ...input, spaceType: 'PERSONAL_DRAFT', spaceId: null }, requestId)
      return { assetId: asset.id, code: asset.code, spaceType: asset.spaceType, status: asset.status,
        annotations: asset.annotations }
    }
    case 'list_inbox': return listInbox(db, actor, input)
    case 'suggest_annotations': {
      const annotations = await suggestAnnotationsForInbox(db, actor, input.assetId, input.annotations, requestId)
      return { assetId: input.assetId, spaceType: 'PERSONAL_DRAFT', annotations }
    }
  }
}

function failure(code: ErrorCode): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: code }] }
}

export async function invokeTool(actor: McpActorContext, params: { name: string; arguments?: unknown },
  deps?: McpDeps): Promise<CallToolResult> {
  const name = McpToolNameSchema.safeParse(params.name)
  const audit = {
    actorType: 'mcp', actorUserId: actor.userId, grantId: actor.grantId, action: 'MCP_TOOL_CALL',
    ...(name.success && { tool: name.data }),
  } as const
  async function reject(code: ErrorCode, outcome: 'DENIED' | 'FAILED', errorCode = code) {
    if (deps) await auditService.record(deps.db, {
      ...audit, requestId: deps.requestId, outcome, errorCode,
      ...(code !== errorCode && { details: { publicCode: code } }),
    })
    return failure(code)
  }
  if (!name.success) return reject('NOT_FOUND', 'FAILED')
  const decision = policyService.canInvokeMcpTool(actor, name.data)
  if (!decision.allowed) return reject(decision.code, 'DENIED')
  if (!deps) return failure('NOT_FOUND')
  const { db, config, requestId } = deps
  const schemas = MCP_TOOL_SCHEMAS[name.data]
  try {
    const parsed = schemas.input.safeParse(params.arguments ?? {})
    if (!parsed.success) {
      // Preserve SSRF_BLOCKED for disallowed schemes rejected by the HTTP-only input contract.
      if (name.data === 'submit_draft') validateSourceUrlInput(params.arguments)
      return reject('VALIDATION_ERROR', 'FAILED')
    }
    // Reunite the validated discriminant and its indexed schema for exhaustive dispatch.
    const call = { name: name.data, input: parsed.data } as Call
    return await db.transaction(async tx => {
      const result = await execute(tx, actor, call, config.appOrigin, requestId)
      const output = schemas.output.parse(result)
      await auditService.record(tx, { ...audit, requestId, outcome: 'SUCCESS' })
      // Refresh last_used_at at most once per minute so parallel tool bursts do not contend on the grant row.
      await tx.update(agentGrants).set({ lastUsedAt: sql`now()` }).where(and(
        eq(agentGrants.id, actor.grantId),
        isNull(agentGrants.revokedAt),
        sql`(${agentGrants.lastUsedAt} IS NULL OR ${agentGrants.lastUsedAt} < now() - interval '60 seconds')`,
      ))
      return { structuredContent: output, content: [{ type: 'text' as const, text: JSON.stringify(output) }] }
    })
  } catch (error) {
    if (error instanceof IngestError || error instanceof TaxonomyError || error instanceof ReferenceServiceError) {
      const failed = ['VALIDATION_ERROR', 'CONFLICT', 'IDEMPOTENCY_CONFLICT', 'INTERNAL_ERROR'].includes(error.code)
      return reject(error.code, failed ? 'FAILED' : 'DENIED',
        error instanceof ReferenceServiceError ? error.auditCode : error.code)
    }
    return reject(error instanceof z.ZodError ? 'VALIDATION_ERROR' : 'INTERNAL_ERROR', 'FAILED')
  }
}
