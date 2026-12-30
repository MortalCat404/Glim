import type { AnnotationDto, AssetDto, DomainSlug, Locale, TechniqueDto } from '@glim/contracts'
import { redactSensitiveString } from '../audit/index.js'

export type SpecAsset = Pick<AssetDto, 'id' | 'code' | 'title' | 'mediaType' | 'licenseType' | 'spaceType'
  | 'whySaved' | 'sourceUrl' | 'width' | 'height' | 'durationMs' | 'motionCode' | 'motionParams' | 'motionIdea'>

export interface AnnotationWithTechnique {
  annotation: AnnotationDto
  technique: Pick<TechniqueDto, 'id' | 'code' | 'nameZh' | 'nameEn' | 'promptSnippetZh' | 'promptSnippetEn' | 'rhythmTags'>
  domainSlug: DomainSlug
}

export interface MarkdownSpecInput {
  asset: SpecAsset
  annotationsWithTechniques: readonly AnnotationWithTechnique[]
  appOrigin: string
  locale?: Locale
}

export function specUrl(origin: string, id: string) {
  return `${origin ? new URL(origin).origin : ''}/api/v1/assets/${encodeURIComponent(id)}.md`
}

export function publicSource(raw: string | null | undefined): string | null {
  if (!raw) return null
  try {
    const url = new URL(raw)
    if (!['https:', 'http:'].includes(url.protocol) ||
      /\/(?:invite|reset-password|tmp-uploads|assets\/(?:originals|derivatives))\//i.test(decodeURIComponent(url.pathname))) {
      return null
    }
    return url.origin + url.pathname
  } catch { return null }
}

// Do not pass through URL userinfo, query parameters, fragments or temporary object paths.
// Apply the same rule to embedded links in notes, technique snippets and motion code.
export function exportText(value: string): string {
  const text = value
    .replace(/https?:\/\/[^\s"'<>`\\]+/gi, raw => publicSource(raw) ?? '[redacted]')
    .replace(/\b(?:authorization|cookie)\s*:\s*[^\r\n]+/gi, '[redacted]')
    .replace(/(?:tmp-uploads|assets\/(?:originals|derivatives))\/[^\s"'<>`]+/gi, '[redacted]')
    .replace(/(["']?\b[\w-]{0,64}(?:token|secret|password|api[_-]?key|signature|storageKey|authorization|cookie)["']?\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi, '$1"[redacted]"')
  return redactSensitiveString(text)
}

export function guardrail(locale: Locale) {
  return locale === 'en'
    ? 'Inspiration only. Borrow techniques only. Do not replicate the original artwork, characters, branding, or exact shots.'
    : '仅供灵感参考。只借鉴技法，禁止复刻原作、角色、品牌标识或具体镜头。'
}

function line(value: string) {
  return exportText(value).replace(/[\r\n]+/g, ' ').replace(/[|<>[\]]/g, '\\$&')
}

export function renderAssetMarkdownSpec({
  asset, annotationsWithTechniques, appOrigin, locale = 'zh-CN',
}: MarkdownSpecInput): string {
  const dimensions = [
    asset.width && asset.height ? `${asset.width} × ${asset.height}` : null,
    asset.durationMs == null ? null : `${asset.durationMs} ms`,
  ].filter(Boolean).join(' / ')
  const rows = [
    ['Media', asset.mediaType], ['License', asset.licenseType], ['Space', asset.spaceType],
    ['Why Saved', asset.whySaved], ['Source', asset.sourceUrl], ['Dimensions/Duration', dimensions],
  ] as const
  const out = [
    `# ${asset.code} · ${line(asset.title || (locale === 'en' ? 'Untitled' : '未命名'))}`, '',
    '| Field | Value |', '| --- | --- |',
    ...rows.map(([name, value]) => `| ${name} | ${line(value || '—')} |`),
    '', `Spec: ${specUrl(appOrigin, asset.id)}`,
  ]
  if (asset.licenseType === 'EXTERNAL_INSPIRATION') {
    out.push('', '## Inspiration-Only Guardrail', '', guardrail(locale))
  }
  if (asset.motionParams?.specPoints?.length || asset.motionParams?.askAi || asset.motionParams?.keepTiming || asset.motionParams?.captureRangeMs) {
    out.push('', '## Reproducible Specs & AI Guide')
    if (asset.motionParams.captureRangeMs) {
      out.push(`- Capture Range: ${asset.motionParams.captureRangeMs.startMs}ms–${asset.motionParams.captureRangeMs.endMs}ms`)
    }
    if (asset.motionParams.specPoints?.length) {
      for (const bullet of asset.motionParams.specPoints) out.push(`- ${line(bullet)}`)
    }
    if (asset.motionParams.keepTiming) {
      out.push('- Fidelity: Preserve exact timing and curve parameters')
    }
    if (asset.motionParams.askAi) {
      out.push(`- How to ask an AI: ${line(asset.motionParams.askAi)}`)
    }
  }
  out.push('', '## Confirmed annotations')
  for (const { annotation: a, technique: t, domainSlug } of annotationsWithTechniques) {
    if (a.state !== 'CONFIRMED' || a.assetId !== asset.id || a.techniqueId !== t.id) continue
    const scope = a.scopeType === 'TIME_RANGE' ? `${a.startMs}ms–${a.endMs}ms`
      : a.scopeType === 'REGION' ? `Normalized region ${JSON.stringify(a.region)}` : 'Whole'
    out.push('', `### ${t.code} · ${line(t.nameZh)} / ${line(t.nameEn)}`,
      `- ${domainSlug} · ${line(scope)}`, `- ZH: ${line(t.promptSnippetZh)}`, `- EN: ${line(t.promptSnippetEn)}`)
    if (a.note) out.push(`- ${line(a.note)}`)
    if (a.motionParams) out.push(`- motionParams: ${line(JSON.stringify(a.motionParams))}`)
  }
  if (asset.mediaType === 'UI_MOTION') {
    out.push('', '## UI motion')
    if (asset.motionParams) out.push('', `motionParams: ${line(JSON.stringify(asset.motionParams))}`)
    if (asset.motionIdea) out.push('', `motionIdea: ${line(JSON.stringify(asset.motionIdea))}`)
    if (asset.motionCode) {
      // Indentation keeps even snippets containing their own fences inert.
      out.push('', 'motionCode', '', ...exportText(asset.motionCode).split(/\r?\n/).map(s => '    ' + s))
    }
  }
  return out.join('\n').trimEnd()
}
