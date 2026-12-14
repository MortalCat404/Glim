const words = new Intl.Segmenter('zh-CN', { granularity: 'word' })
const normalize = (text: string) => text.normalize('NFKC').toLowerCase().trim()
const lexemes = (text: string) => text.match(/[\p{L}\p{N}]+/gu) ?? []

// CJK phrases can start inside a continuous run. Latin terms such as "pan"
// should not match unrelated words such as "panel".
function includesPhrase(input: string, term: string) {
  if (!term || !lexemes(term).length) return false
  const latin = /[\p{Script=Latin}\p{N}]/u
  for (let i = input.indexOf(term); i !== -1; i = input.indexOf(term, i + 1)) {
    if (latin.test(term[0]!) && latin.test(input[i - 1] ?? '')) continue
    if (latin.test(term.at(-1)!) && latin.test(input[i + term.length] ?? '')) continue
    return true
  }
  return false
}

/** Keep words and overlapping pairs. Never span whitespace, punctuation or a field boundary. */
export function tokenizeBilingualText(text: string, dictionaryPhrases: readonly string[] = []): string[] {
  const input = normalize(text)
  const result = new Set<string>()
  for (const { segment, isWordLike } of words.segment(input)) {
    if (isWordLike) for (const token of lexemes(segment)) result.add(token)
  }
  for (const run of input.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu) ?? []) {
    const chars = Array.from(run)
    for (let i = 1; i < chars.length; i++) result.add(chars[i - 1]! + chars[i]!)
  }
  for (const phrase of dictionaryPhrases) {
    const term = normalize(phrase)
    if (includesPhrase(input, term)) result.add(term)
  }
  return [...result]
}

export function formatSearchTokens(parts: Array<string | null | undefined>, dictionaryPhrases?: readonly string[]): string {
  const tokens = new Set<string>()
  for (const part of parts) {
    if (part) for (const token of tokenizeBilingualText(part, dictionaryPhrases)) tokens.add(token)
  }
  return [...tokens].join(' ')
}

/** The only syntax we emit is OR. Also bind the entire result as a SQL parameter. */
export function buildSimpleTsQuery(tokens: readonly string[]): string {
  const terms = new Set<string>()
  for (const token of tokens) {
    for (const term of lexemes(normalize(token))) {
      // Stay below PostgreSQL's 2048-byte per-lexeme limit, even for four-byte characters.
      if (term.length <= 500) terms.add(term)
    }
  }
  return [...terms].join(' | ')
}
