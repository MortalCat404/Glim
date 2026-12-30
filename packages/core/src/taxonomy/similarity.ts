import type {
  CheckSimilarTechniquesRequest, TechniqueDto, TechniqueSimilarityMatch, TechniqueSimilarityReason,
  TechniqueSimilarityTier,
} from '@glim/contracts'

const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/u
const SPLIT_RE = /[\s\-_·/.,;:!?()[\]{}]+/u

export function normalizeTaxonomyTerm(raw: string): string {
  return raw.normalize('NFKC').trim().toLowerCase().replace(SPLIT_RE, ' ').trim()
}

function compactTerm(normalized: string): string {
  return normalized.replace(/\s+/g, '')
}

function hasCjk(value: string): boolean {
  return CJK_RE.test(value)
}

function tokenizeWords(normalized: string): string[] {
  return normalized.split(/\s+/).filter(token => token.length >= 2 || hasCjk(token))
}

function cjkBigrams(value: string): Set<string> {
  const chars = [...value].filter(ch => CJK_RE.test(ch))
  const result = new Set<string>()
  for (let i = 0; i < chars.length - 1; i++) {
    result.add(chars[i]! + chars[i + 1]!)
  }
  return result
}

function diceCoefficient(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0
  let overlap = 0
  for (const token of a) if (b.has(token)) overlap++
  return (2 * overlap) / (a.size + b.size)
}

function jaccardCoefficient(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0
  const setA = new Set(a)
  const setB = new Set(b)
  let overlap = 0
  for (const token of setA) if (setB.has(token)) overlap++
  return overlap / (setA.size + setB.size - overlap)
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  let curr = new Array<number>(b.length + 1)
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i
    const ca = a[i - 1]
    for (let j = 1; j <= b.length; j++) {
      const cost = ca === b[j - 1] ? 0 : 1
      curr[j] = Math.min(prev[j]! + 1, curr[j - 1]! + 1, prev[j - 1]! + cost)
    }
    ;[prev, curr] = [curr, prev]
  }
  return prev[b.length]!
}

interface PairScore {
  tier: TechniqueSimilarityTier
  score: number
  reason: TechniqueSimilarityReason
  matchedTerm: string
}

function scorePair(queryRaw: string, candidateRaw: string, isAlias: boolean, sameDomain: boolean): PairScore | null {
  const qNorm = normalizeTaxonomyTerm(queryRaw)
  const cNorm = normalizeTaxonomyTerm(candidateRaw)
  if (!qNorm || !cNorm) return null
  const qCompact = compactTerm(qNorm)
  const cCompact = compactTerm(cNorm)
  if (qNorm === cNorm || qCompact === cCompact) {
    return {
      tier: 'EXACT',
      score: 1,
      reason: isAlias ? 'EXACT_ALIAS' : 'EXACT_NAME',
      matchedTerm: candidateRaw,
    }
  }

  const domainBonus = sameDomain ? 0.04 : 0
  const qHasCjk = hasCjk(qCompact)
  const cHasCjk = hasCjk(cCompact)
  const minCompact = Math.min(qCompact.length, cCompact.length)
  const maxCompact = Math.max(qCompact.length, cCompact.length)

  // Substring containment requires meaningful length (>= 2 CJK chars or >= 4 Latin chars).
  const minSubLen = qHasCjk && cHasCjk ? 2 : 4
  if (minCompact >= minSubLen && (cCompact.includes(qCompact) || qCompact.includes(cCompact))) {
    const ratio = minCompact / maxCompact
    const score = Math.min(0.95, 0.72 + ratio * 0.2 + domainBonus)
    return { tier: 'HIGH', score, reason: 'SUBSTRING', matchedTerm: candidateRaw }
  }

  // Word-token overlap (Latin / mixed multi-word names).
  const qWords = tokenizeWords(qNorm)
  const cWords = tokenizeWords(cNorm)
  const jaccard = jaccardCoefficient(qWords, cWords)
  if (jaccard >= 0.5) {
    return {
      tier: 'HIGH',
      score: Math.min(0.92, 0.7 + jaccard * 0.2 + domainBonus),
      reason: 'TOKEN_OVERLAP',
      matchedTerm: candidateRaw,
    }
  }

  // CJK bigram Dice overlap.
  if (qHasCjk && cHasCjk) {
    const dice = diceCoefficient(cjkBigrams(qCompact), cjkBigrams(cCompact))
    if (dice >= 0.55) {
      return {
        tier: 'HIGH',
        score: Math.min(0.9, 0.68 + dice * 0.22 + domainBonus),
        reason: 'BIGRAM',
        matchedTerm: candidateRaw,
      }
    }
    if (dice >= 0.35) {
      return {
        tier: 'RELATED',
        score: Math.min(0.7, 0.45 + dice * 0.25 + domainBonus),
        reason: 'BIGRAM',
        matchedTerm: candidateRaw,
      }
    }
  }

  // Same-script edit distance for typos/inflections (never compare short or cross-script strings).
  if (qHasCjk === cHasCjk && minCompact >= 4 && Math.abs(qCompact.length - cCompact.length) <= 3) {
    const dist = levenshtein(qCompact, cCompact)
    const sim = 1 - dist / maxCompact
    if (sim >= 0.78) {
      return {
        tier: 'HIGH',
        score: Math.min(0.9, sim + domainBonus),
        reason: 'EDIT_DISTANCE',
        matchedTerm: candidateRaw,
      }
    }
  }

  // Meaningful shared token (length >= 3) surfaces as a calm RELATED hint.
  const sharedMeaningful = qWords.some(w => w.length >= 3 && cWords.includes(w))
  if (sharedMeaningful) {
    return {
      tier: 'RELATED',
      score: Math.min(0.68, 0.46 + jaccard * 0.25 + domainBonus),
      reason: 'TOKEN_OVERLAP',
      matchedTerm: candidateRaw,
    }
  }

  return null
}

const tierRank: Record<TechniqueSimilarityTier, number> = { EXACT: 3, HIGH: 2, RELATED: 1 }

export function findSimilarTechniquesInList(
  list: readonly TechniqueDto[],
  input: Pick<CheckSimilarTechniquesRequest, 'query' | 'nameEn' | 'domainId' | 'excludeId' | 'limit'>,
): TechniqueSimilarityMatch[] {
  const queries = [input.query, input.nameEn].filter((v): v is string => Boolean(v?.trim()))
  if (!queries.length) return []
  const exclude = input.excludeId?.toLowerCase()
  const limit = input.limit ?? 5
  const matches: TechniqueSimilarityMatch[] = []

  for (const technique of list) {
    if (technique.status !== 'ACTIVE') continue
    if (exclude && technique.id.toLowerCase() === exclude) continue
    const sameDomain = Boolean(input.domainId && technique.domainId === input.domainId)
    const candidates: Array<{ term: string; isAlias: boolean }> = [
      { term: technique.nameZh, isAlias: false },
      { term: technique.nameEn, isAlias: false },
      ...technique.aliasesZh.map(term => ({ term, isAlias: true })),
      ...technique.aliasesEn.map(term => ({ term, isAlias: true })),
    ]
    let best: PairScore | null = null
    for (const q of queries) {
      for (const candidate of candidates) {
        const scored = scorePair(q, candidate.term, candidate.isAlias, sameDomain)
        if (!scored) continue
        if (
          !best
          || tierRank[scored.tier] > tierRank[best.tier]
          || (tierRank[scored.tier] === tierRank[best.tier] && scored.score > best.score)
        ) {
          best = scored
        }
      }
    }
    if (best) {
      matches.push({
        tier: best.tier,
        score: Number(best.score.toFixed(3)),
        reason: best.reason,
        matchedTerm: best.matchedTerm,
        technique,
      })
    }
  }

  matches.sort((a, b) =>
    tierRank[b.tier] - tierRank[a.tier]
    || b.score - a.score
    || a.technique.code.localeCompare(b.technique.code),
  )
  return matches.slice(0, limit)
}
