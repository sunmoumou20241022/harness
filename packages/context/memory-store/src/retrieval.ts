/**
 * Hybrid retrieval over memory entries: an idf-weighted lexical scorer that
 * understands CJK (bigram segmentation) and Latin word tokens, fused with an
 * optional vector retriever through reciprocal-rank fusion (RRF). The lexical
 * path is dependency-free and always available; the vector path activates only
 * when the deployment configures a {@link MemoryEmbedder}. Vectors are never
 * persisted — an embedder may cache internally, and entry counts stay small
 * enough to embed on demand.
 *
 * @module @deepseek-ai/dsh-memory-store/retrieval
 */

import type { MemoryEntry } from './types.ts'

/** One entry with its retrieval score; higher is more relevant. */
export interface ScoredEntry {
  readonly entry: MemoryEntry
  readonly score: number
}

/**
 * Pluggable embedding seam for the vector half of hybrid search. An
 * implementation embeds batches of texts into equal-length vectors; caching is
 * the implementation's concern. When absent, hybrid search degrades to the
 * lexical path only.
 */
export interface MemoryEmbedder {
  /** Stable identity for diagnostics ("deepseek-embed", "local-minilm", …). */
  readonly kind: string
  /** Embed texts, preserving input order; same-length vectors per call. */
  embed(texts: readonly string[]): Promise<readonly (readonly number[])[]>
}

/** Field weights of the entry token bag: a title hit outranks a body hit. */
const FIELD_WEIGHTS = { title: 3, tags: 2, category: 2, content: 1 } as const

/** RRF smoothing constant: the standard k=60 keeps ranks 1..N well separated. */
const RRF_K = 60

/** Candidates a lexical pass keeps before fusion: every entry sharing ≥1 token. */
function lexicalCandidates(queryTokens: readonly string[]): boolean {
  return queryTokens.length > 0
}

/**
 * Tokenize text for lexical retrieval: lowercase Latin/digit words plus CJK
 * bigrams (a single character when the run is length one). Bigrams keep
 * word-order-free recall for languages without spaces, where exact substring
 * matching fails the moment wording shifts.
 * @param text - arbitrary text; case-folded before segmentation.
 * @returns the token bag (duplicates preserved for term frequency).
 */
export function tokenize(text: string): string[] {
  const tokens: string[] = []
  const normalized = text.toLowerCase()
  for (const match of normalized.matchAll(/[a-z0-9]+/g)) tokens.push(match[0])
  for (const match of normalized.matchAll(/[㐀-鿿]+/g)) {
    const run = match[0]
    if (run.length === 1) {
      tokens.push(run)
      continue
    }
    for (let i = 0; i + 1 < run.length; i++) tokens.push(run.slice(i, i + 2))
  }
  return tokens
}

/** Weighted term frequencies of one entry: token → weighted occurrence count. */
function entryTermFrequencies(entry: MemoryEntry): Map<string, number> {
  const bag = new Map<string, number>()
  const add = (tokens: readonly string[], weight: number): void => {
    for (const token of tokens) bag.set(token, (bag.get(token) ?? 0) + weight)
  }
  add(tokenize(entry.title), FIELD_WEIGHTS.title)
  add(tokenize(entry.content), FIELD_WEIGHTS.content)
  add(entry.tags.flatMap(tag => tokenize(tag)), FIELD_WEIGHTS.tags)
  add(tokenize(entry.category), FIELD_WEIGHTS.category)
  return bag
}

/** Total weighted token count of one entry (length normalization denominator). */
function bagSize(frequencies: ReadonlyMap<string, number>): number {
  let total = 0
  for (const count of frequencies.values()) total += count
  return total
}

/**
 * Rank entries against a query by idf-weighted term overlap. Each query token
 * that appears in an entry contributes `idf(token) × (1 + ln(weighted tf))`,
 * normalized by the entry's token-bag size so verbose memories do not drown
 * terse ones. Entries sharing no token with the query score zero.
 * @param entries - candidates to rank.
 * @param queryTokens - pre-tokenized query bag.
 * @returns entries with positive score, best first.
 */
export function lexicalRank(
  entries: readonly MemoryEntry[],
  queryTokens: readonly string[],
): ScoredEntry[] {
  if (!lexicalCandidates(queryTokens)) return []
  const bags = entries.map(entry => ({ entry, bag: entryTermFrequencies(entry) }))
  // Document frequencies over the candidate set itself: relevance is relative
  // to what this search space actually contains.
  const df = new Map<string, number>()
  for (const { bag } of bags) {
    for (const token of bag.keys()) df.set(token, (df.get(token) ?? 0) + 1)
  }
  const total = bags.length
  const idf = (token: string): number => Math.log(1 + total / (1 + (df.get(token) ?? 0)))
  const scored: ScoredEntry[] = []
  for (const { entry, bag } of bags) {
    const size = bagSize(bag)
    if (size === 0) continue
    let score = 0
    const seen = new Set<string>()
    for (const token of queryTokens) {
      if (seen.has(token)) continue
      seen.add(token)
      const tf = bag.get(token)
      if (tf === undefined) continue
      score += idf(token) * (1 + Math.log(tf)) / Math.sqrt(size)
    }
    if (score > 0) scored.push({ entry, score })
  }
  return scored.sort((a, b) => b.score - a.score || a.entry.createdAt.localeCompare(b.entry.createdAt))
}

/** Cosine similarity of two equal-length vectors; 0 for empty or zero vectors. */
function cosine(a: readonly number[], b: readonly number[]): number {
  if (a.length === 0 || a.length !== b.length) return 0
  let dot = 0
  let normA = 0
  let normB = 0
  for (let i = 0; i < a.length; i++) {
    const x = a[i]!
    const y = b[i]!
    dot += x * y
    normA += x * x
    normB += y * y
  }
  if (normA === 0 || normB === 0) return 0
  return dot / (Math.sqrt(normA) * Math.sqrt(normB))
}

/**
 * Build the text presented to an embedding provider for one memory.
 * @param entry - memory entry whose title, content, and tags are embedded.
 * @returns title-first text with empty sections omitted.
 */
export function entryEmbeddingText(entry: MemoryEntry): string {
  return [entry.title, entry.content, entry.tags.join(' ')].filter(part => part !== '').join('\n')
}

/**
 * Reciprocal-rank fusion: each source contributes `1/(k + rank)` per entry, so
 * two lists that agree push an entry up without any score-scale calibration
 * between lexical and vector measures.
 * @param rankings - ranked entry lists, best first; empty lists are ignored.
 * @returns fused entries, best first, with the fused score attached.
 */
export function reciprocalRankFusion(
  ...rankings: readonly (readonly MemoryEntry[])[]
): ScoredEntry[] {
  const fused = new Map<string, { entry: MemoryEntry; score: number }>()
  for (const ranking of rankings) {
    for (let rank = 0; rank < ranking.length; rank++) {
      const entry = ranking[rank]!
      const contribution = 1 / (RRF_K + rank + 1)
      const current = fused.get(entry.id)
      if (current === undefined) {
        fused.set(entry.id, { entry, score: contribution })
      } else {
        current.score += contribution
      }
    }
  }
  return [...fused.values()]
    .sort((a, b) => b.score - a.score || a.entry.createdAt.localeCompare(b.entry.createdAt))
    .map(({ entry, score }) => ({ entry, score }))
}

/** Options controlling the vector collaborator and result cap for one search. */
export interface HybridSearchOptions {
  /** Embedder for the vector half; absent means lexical-only retrieval. */
  embedder?: MemoryEmbedder | undefined
  /** Maximum entries returned. */
  topK: number
}

/**
 * Hybrid retrieval over memory entries. With a query: lexical ranking fused
 * (RRF) with vector ranking when an embedder is configured. Without a query:
 * chronological order (the browsing case — ranking would be arbitrary).
 * @param entries - full candidate set (already tier/category/tag filtered).
 * @param query - free-text query; empty string means "browse, don't rank".
 * @param options - embedder and result cap.
 * @returns up to `topK` entries, best first (or chronological when unranked).
 */
export async function hybridSearch(
  entries: readonly MemoryEntry[],
  query: string,
  options: HybridSearchOptions,
): Promise<ScoredEntry[]> {
  const queryTokens = tokenize(query)
  if (queryTokens.length === 0) {
    return entries.slice(-options.topK).map(entry => ({ entry, score: 0 }))
  }
  const lexical = lexicalRank(entries, queryTokens)
  if (options.embedder === undefined) {
    return lexical.slice(0, options.topK)
  }
  const texts = [query, ...entries.map(entryEmbeddingText)]
  const vectors = await options.embedder.embed(texts)
  if (vectors.length !== texts.length) {
    throw new Error(`embedder "${options.embedder.kind}" returned ${vectors.length} vectors for ${texts.length} texts`)
  }
  const queryVector = vectors[0]!
  const vectorRanking: ScoredEntry[] = entries
    .map((entry, i) => ({ entry, score: cosine(queryVector, vectors[i + 1]!) }))
    .filter(scored => scored.score > 0)
    .sort((a, b) => b.score - a.score || a.entry.createdAt.localeCompare(b.entry.createdAt))
  const fused = reciprocalRankFusion(
    lexical.map(scored => scored.entry),
    vectorRanking.map(scored => scored.entry),
  )
  return fused.slice(0, options.topK)
}
