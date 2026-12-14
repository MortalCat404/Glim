import { describe, expect, it } from 'vitest'
import { buildSimpleTsQuery, formatSearchTokens, tokenizeBilingualText } from '../tokenizer.js'

describe('bilingual full-text input', () => {
  it('keeps Chinese words, overlapping bigrams across word boundaries and controlled phrases', () => {
    const tokens = tokenizeBilingualText('镜头慢慢靠近，SLOW Push-in ４K', ['镜头慢慢靠近', 'slow push', '变焦'])
    expect(tokens).toEqual(expect.arrayContaining(['镜头', '头慢', '慢慢', '慢靠', '靠近', '镜头慢慢靠近',
      'slow', 'push', 'in', '4k', 'slow push']))
    expect(tokens).not.toContain('变焦')
    expect(tokenizeBilingualText('panel', ['pan'])).not.toContain('pan')
    expect(tokenizeBilingualText('光，影')).not.toContain('光影')
    expect(tokenizeBilingualText('𠀀镜头')).toContain('𠀀镜')
  })
  it('deduplicates across independent fields with no artificial pairs', () => {
    expect(formatSearchTokens(['Pan', null, 'PAN', undefined, 'Tilt'])).toBe('pan tilt')
    expect(formatSearchTokens(['镜头', '靠近'])).not.toContain('头靠')
    expect(formatSearchTokens([null, ''])).toBe('')
  })
  it('constructs a simple disjunction even for hostile untrusted dictionary tokens', () => {
    expect(buildSimpleTsQuery(["a&b|!(c):*'\\d", "镜头' | !'靠近", 'Ａ'])).toBe('a | b | c | d | 镜头 | 靠近')
    expect(buildSimpleTsQuery(["&|!():*'\\", '\0', '长'.repeat(800)])).toBe('')
    expect(buildSimpleTsQuery(["' ); DROP TABLE assets; --"])).toBe('drop | table | assets')
  })
})
