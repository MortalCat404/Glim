import { randomUUID } from 'node:crypto'
import { CompilePromptResponseSchema, PromptTargetSchema, type WebActorContext } from '@glim/contracts'
import type { GlimDb } from '@glim/db'
import { auditService } from '../../audit/index.js'
import { policyService } from '../../policy/index.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { compileReferencePrompt, detectBasketConflicts, publicSource, renderAssetMarkdownSpec, type AnnotationWithTechnique, type SpecAsset } from '../index.js'
import { assemblePrompt } from '../prompt-compiler.js'

const appOrigin = 'https://glim.example.org'
const asset = {
  id: randomUUID(), code: 'A-101', title: 'Slide | reveal', licenseType: 'EXTERNAL_INSPIRATION',
  mediaType: 'UI_MOTION', spaceType: 'TEAM_PUBLIC', whySaved: 'soft landing',
  width: 320, height: 480, durationMs: 6000, sourceUrl: 'https://someone:pass@example.org/card?X-Amz-Signature=private#secret',
  motionCode: 'move(x)\n```\n// Bearer unsafe\n// Authorization: Bearer unsafe', motionParams: { durationMs: 300, easing: 'ease-out', spring: { damping: 15 } },
  motionIdea: { trigger: 'click', change: 'grow', endState: 'open' },
  styleTags: ['minimal'], dominantColors: ['#abc123'], originalStorageKey: 'internal-file',
} satisfies SpecAsset & { styleTags: string[]; dominantColors: string[]; originalStorageKey: string }
const now = new Date().toISOString()
const techniqueId = randomUUID()
const row: AnnotationWithTechnique = {
  annotation: {
    id: randomUUID(), assetId: asset.id, techniqueId, state: 'CONFIRMED', scopeType: 'TIME_RANGE',
    startMs: 2000, endMs: 5000, confidence: null, motionParams: { delayMs: 15 }, createdAt: now, updatedAt: now,
  },
  technique: { id: techniqueId, code: 'T-101', nameZh: '滑入', nameEn: 'Slide', rhythmTags: ['smooth'],
    promptSnippetZh: '缓缓入场', promptSnippetEn: 'Glide into view' },
  domainSlug: 'motion',
}

describe('batch authorization', () => {
  const actor: WebActorContext = { type: 'web', userId: 'owner', role: 'MEMBER', status: 'ACTIVE', projectSpaceIds: [] }
  const first = { ...asset, ownerId: actor.userId, status: 'ACTIVE', spaceId: null, embargo: null }
  const second = { ...first, id: randomUUID(), code: 'A-102', ownerId: 'another' }
  const request = { target: 'CODE_AGENT', items: [{ assetId: second.id }, { assetId: first.id }], purpose: 'Design' }
  const options = { appOrigin, requestId: 'test' }
  afterEach(() => { vi.restoreAllMocks() })
  function setup(rows: unknown[]) {
    const assets = { from: () => assets, leftJoin: () => assets, where: () => assets, orderBy: () => assets, for: () => rows }
    const annotations = { from: () => annotations, innerJoin: () => annotations, where: () => annotations, orderBy: () => [] }
    const select = vi.fn().mockReturnValueOnce(assets).mockReturnValueOnce(annotations)
    const db = { transaction: (fn: (tx: unknown) => unknown) => fn({ select }) } as unknown as GlimDb
    const evaluate = vi.spyOn(policyService, 'evaluateAsset')
    const audit = vi.spyOn(auditService, 'record').mockResolvedValue({} as never)
    return { db, select, audit, evaluate }
  }
  it.each([
    [{ licenseType: 'CONFIDENTIAL' }, 'CONFIDENTIAL_BLOCKED'],
    [{ spaceType: 'PERSONAL_DRAFT' }, 'NOT_FOUND'],
    [{ status: 'ARCHIVED' }, 'NOT_FOUND'],
    [{ spaceType: 'PROJECT_SPACE', spaceId: randomUUID(), embargo: new Date(Date.now() + 60_000) }, 'NOT_FOUND'],
    [null, 'NOT_FOUND'],
  ] as const)('fails the whole request before fetching annotations for %j', async (change, code) => {
    const { db, select, evaluate, audit } = setup(change ? [first, { ...second, ...change }] : [first])
    await expect(compileReferencePrompt(db, actor, request, options)).rejects.toMatchObject({ code })
    expect(evaluate).toHaveBeenCalledTimes(change ? 2 : 1)
    expect(select).toHaveBeenCalledOnce()
    expect(audit).not.toHaveBeenCalled()
  })
  it('masks an invisible target before any visible confidential restriction', async () => {
    const { db, select } = setup([{ ...first, licenseType: 'CONFIDENTIAL' }, { ...second, spaceType: 'PERSONAL_DRAFT' }])
    await expect(compileReferencePrompt(db, actor, request, options)).rejects.toMatchObject({ code: 'NOT_FOUND' })
    expect(select).toHaveBeenCalledOnce()
  })

  it('orders sources by input, reads in two batches and audits without prompt content', async () => {
    const { db, select, audit } = setup([first, second])
    const response = await compileReferencePrompt(db, actor, request, options)
    expect(response.skeleton.source).toMatch(/^#A-102.*\n#A-101/)
    expect(response.skeleton.borrow).toContain('damping')
    expect(select).toHaveBeenCalledTimes(2)
    expect(audit).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({
      action: 'PROMPT_COMPILE', details: { itemCount: 2, target: 'CODE_AGENT' },
    }))
  })
})

describe('shared specification', () => {
  it('projects only HTTP origins and paths, never credentials or temporary object paths', () => {
    expect(publicSource(asset.sourceUrl)).toBe('https://example.org/card')
    expect(publicSource('http://cdn.example.org:8080/a%20b?q=private#frag')).toBe('http://cdn.example.org:8080/a%20b')
    for (const raw of [undefined, null, '', ' ', 'bad', 'file:///test', 'ftp://example.org/abc',
      'https://example.org/tmp-uploads/key', 'https://example.org/%69nvite/private']) {
      expect(publicSource(raw)).toBeNull()
    }
  })

  it('renders only confirmed annotations and safe source links, including motion and region information', () => {
    const md = renderAssetMarkdownSpec({ asset, appOrigin, annotationsWithTechniques: [
      row, { ...row, annotation: { ...row.annotation, state: 'AI', note: 'hidden suggestion' } },
      { ...row, annotation: { ...row.annotation, scopeType: 'REGION', startMs: null, endMs: null,
        region: { x: 0, y: 0.5, width: 1, height: 0.3 }, note: 'assets/originals/private/1/key' } },
    ] })
    for (const phrase of ['# A-101 · Slide', '320 × 480', '6000 ms', 'https://example.org/card', '2000ms–5000ms',
      'T-101', '缓缓入场', 'Glide into view', 'Normalized region', 'delayMs', 'move(x)', 'motionIdea', 'damping',
      'Inspiration-Only Guardrail']) expect(md).toContain(phrase)
    expect(md).not.toMatch(/internal-file|unsafe|private|secret|someone|pass|hidden suggestion|assets\/originals/)
  })
  it('omits the guardrail for internal work and strips sensitive parameters even inside motion JSON', () => {
    const md = renderAssetMarkdownSpec({ asset: { ...asset, licenseType: 'INTERNAL_ORIGINAL',
      motionParams: { extra: { token: 'sensitive', href: 'https://example.org/a?sig=hidden' } } },
    annotationsWithTechniques: [], appOrigin })
    expect(md).not.toMatch(/Guardrail|sensitive|hidden/)
    expect(md).toContain('| License | INTERNAL_ORIGINAL |')
  })
})

describe('five-part reference prompts', () => {
  it.each([
    ['INTERNAL_ORIGINAL', '内部原创'], ['COMMERCIAL', '可商用素材'],
    ['EXTERNAL_INSPIRATION', '外部参考·仅灵感'], ['CONFIDENTIAL', '保密'],
  ] as const)('localizes %s only in Chinese prompts', (licenseType, label) => {
    const input = { target: 'GENERAL_CHAT' as const, items: [{ assetId: asset.id }], purpose: 'Review' }
    const refs = [{ ...asset, licenseType }]
    const result = assemblePrompt(input, refs, [], appOrigin)
    expect(result.prompt).toContain(label)
    expect(result.prompt).not.toContain(licenseType)
    expect(assemblePrompt({ ...input, locale: 'zh-CN' }, refs, [], appOrigin).skeleton.source).toContain(label)
    expect(assemblePrompt({ ...input, locale: 'en' }, refs, [], appOrigin).skeleton.source).toContain(licenseType)
  })

  it.each(PromptTargetSchema.options)('renders %s with annotated dimensions and mandatory restrictions', target => {
    const result = assemblePrompt({ target, locale: 'en', purpose: 'Prototype', taskDescription: 'A dashboard',
      items: [{ assetId: asset.id, doNotBorrow: ['logo'] }] }, [asset], [row], appOrigin)
    expect(CompilePromptResponseSchema.parse(result)).toEqual(result)
    expect(result.prompt.match(/^## /gm)).toHaveLength(5)
    expect(result.skeleton.borrow).toContain('motion')
    expect(result.skeleton.doNotBorrow).toMatch(/logo[\s\S]*Inspiration only/)
    expect(result.skeleton.purpose).toContain('A dashboard')
    expect(result.warnings[0]?.code).toBe('INSPIRATION_GUARDRAIL')
    const checks = {
      VIDEO_GEN: ['2.0s–5.0s', 'Glide into view', 'smooth', 'camera movement'],
      IMAGE_GEN: ['composition', 'lighting', 'color', 'negative prompt'],
      CODE_AGENT: [appOrigin + '/api/v1/assets/' + asset.id + '.md', '// ref: glim #A-101', 'ease-out', 'damping'],
      GENERAL_CHAT: ['visual brief'], COLLEAGUE: ['three sentences'],
    }
    for (const phrase of checks[target]) expect(result.prompt).toContain(phrase)
  })
  it('honors explicit overrides and excludes unrelated parameters and snippets', () => {
    const result = assemblePrompt({ target: 'IMAGE_GEN', purpose: '配色', items: [{ assetId: asset.id, borrow: ['color'] }] },
      [asset], [row], appOrigin)
    expect(result.skeleton.borrow).toContain('#abc123')
    expect(result.skeleton.borrow).not.toMatch(/缓缓入场|damping/)
  })
  it('warns across references in either language and names only involved assets', () => {
    const a = { assetId: asset.id, licenseType: asset.licenseType, styleTags: ['克制高级感'], rhythmTags: ['Slow'] }
    const b = { ...a, assetId: randomUUID(), licenseType: 'COMMERCIAL' as const, styleTags: ['playful'], rhythmTags: ['卡点'] }
    const warnings = detectBasketConflicts([a, b, { ...b, assetId: randomUUID(), styleTags: [], rhythmTags: [] }])
    expect(warnings.map(w => w.code)).toEqual(['RHYTHM_CONFLICT', 'STYLE_CONFLICT', 'INSPIRATION_GUARDRAIL'])
    expect(warnings[0]?.assetIds).toEqual([a.assetId, b.assetId])
    expect(warnings[2]?.assetIds).toEqual([a.assetId])
    expect(detectBasketConflicts([b])).toEqual([])
  })

  it('prioritizes measured asset specPoints and separates adaptation askAi cues in prompts and markdown', () => {
    const richAsset = {
      ...asset,
      motionParams: {
        durationMs: 320,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        specPoints: ['stiffness: 380, damping: 18', 'opacity 0 -> 1 over 240ms'],
        askAi: 'Make the card lift softly with spring physics on press',
        keepTiming: true,
        captureRangeMs: { startMs: 400, endMs: 1800 },
      },
    }
    const result = assemblePrompt({
      target: 'CODE_AGENT', locale: 'en', purpose: 'Button hover', items: [{ assetId: richAsset.id }],
    }, [richAsset], [row], appOrigin)
    expect(result.skeleton.borrow).toContain('Measured specs: stiffness: 380, damping: 18; opacity 0 -> 1 over 240ms')
    expect(result.skeleton.borrow).toContain('Preserve exact timing & easing parameters')
    expect(result.skeleton.borrow).toContain('Adaptation cue: Make the card lift softly with spring physics on press')
    expect(result.skeleton.borrow.indexOf('Measured specs')).toBeLessThan(result.skeleton.borrow.indexOf('Glide into view'))
    const md = renderAssetMarkdownSpec({ asset: richAsset, annotationsWithTechniques: [row], appOrigin, locale: 'en' })
    expect(md).toContain('## Reproducible Specs & AI Guide')
    expect(md).toContain('Capture Range: 400ms–1800ms')
    expect(md).toContain('How to ask an AI: Make the card lift softly with spring physics on press')
  })
})
