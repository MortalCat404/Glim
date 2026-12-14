import type { LicenseType, Locale, PromptConflictWarning } from '@glim/contracts'

export interface BasketConflictItem {
  assetId: string
  licenseType: LicenseType
  styleTags: readonly string[]
  rhythmTags: readonly string[]
}

const slow = ['slow', 'deliberate', 'smooth', 'calm', '缓慢', '丝滑', '克制']
const fast = ['fast', 'hard-cut', 'punchy', 'beat-sync', '快节奏', '硬切', '卡点', '强节奏']
const minimal = ['minimal', 'minimalist', 'restrained', '克制高级感', '极简']
const playful = ['playful', 'energetic', 'high-energy', '活泼']

export function detectBasketConflicts(items: readonly BasketConflictItem[], locale: Locale = 'zh-CN'): PromptConflictWarning[] {
  const warnings: PromptConflictWarning[] = []
  function warn(code: PromptConflictWarning['code'], matches: BasketConflictItem[], zh: string, en: string) {
    const assetIds = [...new Set(matches.map(item => item.assetId))]
    if (assetIds.length) warnings.push({ code, assetIds, message: locale === 'en' ? en : zh })
  }
  function opposites(key: 'rhythmTags' | 'styleTags', left: string[], right: string[]) {
    const has = (tags: readonly string[], group: string[]) =>
      tags.some(tag => group.includes(tag.trim().toLowerCase().replace(/[\s_]+/g, '-')))
    const a = items.filter(item => has(item[key], left))
    const b = items.filter(item => has(item[key], right))
    return a.some(x => b.some(y => y.assetId !== x.assetId)) ? [...a, ...b] : []
  }
  warn('RHYTHM_CONFLICT', opposites('rhythmTags', slow, fast),
    '舒缓与强节奏并存，建议标明各自适用的段落。', 'Consider assigning slow pacing and punchy cuts to different beats.')
  warn('STYLE_CONFLICT', opposites('styleTags', minimal, playful),
    '克制与活泼并存，建议选定一种主风格。', 'Consider choosing either restraint or playfulness as the dominant style.')
  warn('INSPIRATION_GUARDRAIL', items.filter(item => item.licenseType === 'EXTERNAL_INSPIRATION'),
    '含外部参考，仅可借鉴技法，请勿复刻原作。', 'External inspiration only. Borrow techniques without copying the original.')
  return warnings
}
