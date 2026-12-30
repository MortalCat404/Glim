import {
  CompilePromptRequestSchema, CompilePromptResponseSchema,
  type ActorContext, type AssetDto, type AssetPolicyTarget, type CompilePromptRequest, type CompilePromptResponse,
  type DomainSlug, type ErrorCode, type PromptSkeleton, type PromptTarget,
} from '@glim/contracts'
import { annotations, assets, domains, spaces, techniques, type GlimDbOrTx } from '@glim/db'
import { and, eq, inArray, isNull } from 'drizzle-orm'
import { auditService } from '../audit/index.js'
import { policyService } from '../policy/index.js'
import { detectBasketConflicts } from './conflict-detector.js'
import { exportText, guardrail, specUrl, type AnnotationWithTechnique } from './markdown-spec.js'

export class ReferenceServiceError extends Error {
  constructor(readonly code: ErrorCode, readonly auditCode: ErrorCode = code) { super(code) }
}

// Inbox permission on an owned draft does not make it a catalog reference.
// Keep the policy denial for the audit log only, never in the public error.
export function requireVisibleReference(actor: ActorContext, asset: AssetPolicyTarget) {
  const decision = policyService.evaluateAsset(actor, asset)
  if (!decision.capabilities.canView || (actor.type === 'mcp' &&
    (decision.effectiveSpaceType !== 'TEAM_PUBLIC' || asset.licenseType === 'CONFIDENTIAL'))) {
    const reason = decision.denyReasons.find(r => r.capability === 'canView')?.code ?? 'FORBIDDEN'
    throw new ReferenceServiceError('NOT_FOUND', reason)
  }
  return decision
}

export async function confirmedTechniques(db: GlimDbOrTx, ids: string[]): Promise<AnnotationWithTechnique[]> {
  const rows = await db.select({
    annotation: annotations, domainSlug: domains.slug,
    technique: {
      id: techniques.id, code: techniques.code, nameZh: techniques.nameZh, nameEn: techniques.nameEn,
      promptSnippetZh: techniques.promptSnippetZh, promptSnippetEn: techniques.promptSnippetEn,
      rhythmTags: techniques.rhythmTags,
    },
  }).from(annotations)
    .innerJoin(techniques, eq(techniques.id, annotations.techniqueId))
    .innerJoin(domains, eq(domains.id, techniques.domainId))
    .where(and(inArray(annotations.assetId, ids), eq(annotations.state, 'CONFIRMED'), isNull(annotations.rejectedAt)))
    .orderBy(annotations.startMs, annotations.createdAt, annotations.id)
  return rows.map(({ annotation: a, technique, domainSlug }) => ({
    technique, domainSlug, annotation: {
      id: a.id, techniqueId: a.techniqueId, assetId: a.assetId, scopeType: a.scopeType, state: a.state,
      startMs: a.startMs, endMs: a.endMs, region: a.region, confidence: a.confidence, note: a.note,
      motionParams: a.motionParams, createdAt: a.createdAt.toISOString(), updatedAt: a.updatedAt.toISOString(),
    },
  }))
}

type ReferenceAsset = Pick<AssetDto, 'id' | 'code' | 'title' | 'whySaved' | 'licenseType' | 'styleTags'
  | 'motionParams' | 'motionIdea' | 'dominantColors'>

const guidance: Record<PromptTarget, [string, string]> = {
  VIDEO_GEN: ['按时间段写出镜头和节奏，用英文描述 motion, camera movement, lighting, pacing。',
    'Write a timed shot list with English motion, camera movement, lighting and pacing keywords.'],
  IMAGE_GEN: ['描述构图、光线和色彩，并单列负面约束。',
    'Specify composition, lighting and color, followed by a negative prompt for excluded details.'],
  CODE_AGENT: ['实现交互动效，明确 timing、easing 和 spring 参数，支持减少动态效果，保留以下代码注释。',
    'Implement timing, easing and spring parameters with reduced-motion support. Include these code comments.'],
  GENERAL_CHAT: ['整理为视觉简报，按目标、可借鉴技法和待讨论问题分节。',
    'Draft a visual brief organized by objective, techniques and open questions for discussion.'],
  COLLEAGUE: ['用三句话对齐方向、取舍和下一步。', 'Align the team in three sentences on direction, trade-offs and next steps.'],
}
const zhLicenses: Record<AssetDto['licenseType'], string> = {
  INTERNAL_ORIGINAL: '内部原创', COMMERCIAL: '可商用素材', EXTERNAL_INSPIRATION: '外部参考·仅灵感', CONFIDENTIAL: '保密',
}
const zhDomains: Record<DomainSlug, string> = {
  motion: '动态图形', web_interaction: '网页交互', camera_movement: '运镜与剪辑', lighting: '摄影光色',
  art_style: '画风材质', diagram: '图解图表', composition: '构图', color: '色彩',
  editing: '剪辑', typography: '排版', ui_component: 'UI 组件',
}
const enDomains: Record<DomainSlug, string> = {
  motion: 'motion graphics', web_interaction: 'web interaction', camera_movement: 'camera & editing',
  lighting: 'photo & lighting', art_style: 'art styles & shaders', diagram: 'diagrams & charts',
  composition: 'composition', color: 'color', editing: 'editing', typography: 'typography',
  ui_component: 'UI components',
}

function seconds(ms: number) {
  return (ms / 1000).toFixed(3).replace(/0{1,2}$/, '') + 's'
}

// Pure assembly is internal. Its caller must authorize the entire batch before joining annotations.
export function assemblePrompt(input: CompilePromptRequest, references: ReferenceAsset[],
  annotationsWithTechniques: AnnotationWithTechnique[], appOrigin: string): CompilePromptResponse {
  const { target, locale = 'zh-CN' } = input
  const english = locale === 'en'
  const code = target === 'CODE_AGENT'
  const sources: string[] = []
  const borrow: string[] = []
  const exclusions: string[] = []
  const conflicts = references.map((asset, index) => {
    const item = input.items[index]!
    const annotationIds = item.annotationIds && new Set(item.annotationIds.map(id => id.toLowerCase()))
    const relevant = annotationsWithTechniques.filter(({ annotation }) => annotation.assetId === asset.id
      && annotation.state === 'CONFIRMED' && (!annotationIds || annotationIds.has(annotation.id)))
    const dimensions = [...new Set(item.borrow ?? relevant.map(row => row.domainSlug))]
    const selected = relevant.filter(row => dimensions.includes(row.domainSlug))
    const label = '#' + asset.code
    const license = english ? asset.licenseType : zhLicenses[asset.licenseType]
    sources.push([label, asset.title, license, code && specUrl(appOrigin, asset.id)].filter(Boolean).join(' · '))
    const details = dimensions.map(slug => english ? enDomains[slug] : zhDomains[slug])
    const params = asset.motionParams
    if (target !== 'COLLEAGUE' && params) {
      if (params.captureRangeMs && target !== 'IMAGE_GEN') {
        details.push(`${english ? 'Capture range' : '截取区间'}: ${seconds(params.captureRangeMs.startMs)}–${seconds(params.captureRangeMs.endMs)}`)
      }
      if (params.specPoints?.length) {
        details.push(`${english ? 'Measured specs' : '实测规格'}: ${params.specPoints.join('; ')}`)
      }
      if (params.keepTiming && target !== 'IMAGE_GEN') {
        details.push(english ? 'Preserve exact timing & easing parameters' : '严格保持时间轴与缓动参数')
      }
      if (params.askAi) {
        details.push(`${english ? 'Adaptation cue' : 'AI 改写指令'}: ${params.askAi}`)
      }
    }
    for (const { annotation: a, technique: t } of selected) {
      const en = english || target === 'VIDEO_GEN'
      const time = a.startMs != null && a.endMs != null ? `${seconds(a.startMs)}–${seconds(a.endMs)}` : ''
      if (target === 'COLLEAGUE') {
        details.push([time, en ? t.nameEn : t.nameZh].filter(Boolean).join(' '))
        continue
      }
      details.push([
        target !== 'IMAGE_GEN' && time, a.region && JSON.stringify(a.region), t.code, en ? t.nameEn : t.nameZh,
        (en ? t.promptSnippetEn : t.promptSnippetZh) || t.promptSnippetEn || t.promptSnippetZh,
        target === 'VIDEO_GEN' && t.rhythmTags.join(', '), a.note,
        target !== 'IMAGE_GEN' && a.motionParams && JSON.stringify(a.motionParams),
      ].filter(Boolean).join(' '))
    }
    if (target !== 'COLLEAGUE' && (dimensions.includes('motion') || dimensions.includes('web_interaction')
      || (code && !item.borrow && !item.annotationIds))) {
      if (asset.motionParams) {
        const { specPoints: _sp, askAi: _ai, keepTiming: _kt, captureRangeMs: _cr, ...numericParams } = asset.motionParams
        if (Object.keys(numericParams).length) details.push(JSON.stringify(numericParams))
      }
      if (asset.motionIdea) details.push(JSON.stringify(asset.motionIdea))
    }
    if ((dimensions.includes('color') || dimensions.includes('lighting')) && asset.dominantColors.length) {
      details.push(asset.dominantColors.join(', '))
    }
    if (!details.length) {
      details.push(item.borrow || item.annotationIds ? (english ? 'Context only' : '仅作背景')
        : asset.whySaved || (english ? 'Overall visual direction' : '整体视觉方向'))
    }
    borrow.push(`${label} · ${details.join(' / ')}`)
    if (item.doNotBorrow?.length) exclusions.push(`${label} · ${item.doNotBorrow.join(', ')}`)
    return {
      assetId: asset.id, licenseType: asset.licenseType, styleTags: asset.styleTags,
      rhythmTags: selected.flatMap(row => row.technique.rhythmTags),
    }
  })
  const warnings = detectBasketConflicts(conflicts, locale)
  if (warnings.some(w => w.code === 'INSPIRATION_GUARDRAIL')) exclusions.push(guardrail(locale))
  const instructions = [guidance[target][english ? 1 : 0]]
  if (code) instructions.push(...references.map(asset => `// ref: glim #${asset.code}`))
  const skeleton: PromptSkeleton = {
    source: exportText(sources.join('\n')),
    borrow: exportText(borrow.join('\n')),
    doNotBorrow: exportText(exclusions.join('\n') || (english ? 'No additional exclusions' : '无额外限制')),
    purpose: exportText([input.purpose, input.taskDescription].filter(Boolean).join('\n')),
    outputGuidance: instructions.join('\n'),
  }
  const labels = english ? ['Source', 'Borrow', 'Do not borrow', 'Purpose', 'Output guidance']
    : ['参考来源', '借鉴', '不借鉴', '用途', '输出要求']
  const prompt = Object.values(skeleton).map((part, i) => `## ${labels[i]}\n${part}`).join('\n\n')
  return CompilePromptResponseSchema.parse({ prompt, skeleton, warnings })
}

export async function compileReferencePrompt(db: GlimDbOrTx, actor: ActorContext, rawInput: unknown,
  options: { appOrigin: string; requestId: string }): Promise<CompilePromptResponse> {
  const input = CompilePromptRequestSchema.parse(rawInput)
  const ids = input.items.map(item => item.assetId.toLowerCase())
  if (actor.type === 'mcp') {
    const check = policyService.canInvokeMcpTool(actor, 'compose_reference_prompt')
    if (!check.allowed) throw new ReferenceServiceError(check.code)
  }
  return db.transaction(async tx => {
    const rows = await tx.select({
      id: assets.id, code: assets.code, title: assets.title, whySaved: assets.whySaved,
      ownerId: assets.ownerId, spaceType: assets.spaceType, spaceId: assets.spaceId,
      status: assets.status, embargo: spaces.embargoUntil, licenseType: assets.licenseType,
      motionParams: assets.motionParams, motionIdea: assets.motionIdea,
      styleTags: assets.styleTags, dominantColors: assets.dominantColors,
    }).from(assets).leftJoin(spaces, eq(assets.spaceId, spaces.id))
      .where(inArray(assets.id, ids)).orderBy(assets.id).for('share', { of: assets })
    // Check the entire batch for invisible targets before revealing any export restrictions.
    const decisions = rows.map(row => requireVisibleReference(actor, {
      ...row, spaceEmbargoUntil: row.embargo?.toISOString() ?? null,
    }))
    if (rows.length !== new Set(ids).size) throw new ReferenceServiceError('NOT_FOUND')
    if (decisions.some(d => !d.capabilities.canExportPrompt)) {
      throw new ReferenceServiceError('CONFIDENTIAL_BLOCKED')
    }
    const byId = new Map(rows.map(row => [row.id, row]))
    const annotations = await confirmedTechniques(tx, ids)
    const result = assemblePrompt(input, ids.map(id => byId.get(id)!), annotations, options.appOrigin)
    await auditService.record(tx, {
      requestId: options.requestId, actorType: actor.type, actorUserId: actor.userId,
      grantId: actor.type === 'mcp' ? actor.grantId : null, action: 'PROMPT_COMPILE', outcome: 'SUCCESS',
      details: { target: input.target, itemCount: ids.length },
    })
    return result
  })
}
