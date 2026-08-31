/**
 * The built-in local embedder: deterministic character n-gram hashing into a
 * fixed-width L2-normalized vector. Zero dependencies, zero network, no model
 * — its job is not semantic understanding but sublexical fuzz: "seraxng" and
 * "searxng", typo'd and reworded queries share most of their n-grams, so the
 * vector half of hybrid search catches what exact-token lexical matching
 * structurally cannot. Script-aware orders keep short Chinese phrases
 * findable: CJK runs emit 2-grams AND 3-grams (a two-character query like
 * "记忆" overlaps the entry "记忆系统"), Latin runs emit 3-grams (words are
 * short enough that 2-grams add noise). A deployment with a real embedding
 * provider passes a {@link MemoryEmbedder} through {@link MemoryStoreServices}
 * instead; the built-in turns off via `embedder: 'none'`.
 *
 * @module @deepseek-ai/dsh-memory-store/embedder
 */

import type { MemoryEmbedder } from './retrieval.ts'

/** Vector width: 512 buckets keep n-gram collisions rare at memory scale. */
const DIMENSIONS = 512

/** Character code range of the CJK ideographs the run regex matches. */
const CJK_RUN = /[㐀-鿿]/

/** N-gram orders per script: CJK needs the 2-gram recall, Latin does not. */
const CJK_ORDERS = [2, 3] as const
const LATIN_ORDERS = [3] as const

/** FNV-1a 32-bit hash of one n-gram. */
function fnv1a(text: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return hash >>> 0
}

/**
 * Extract character n-grams over the same run classes the lexical tokenizer
 * uses: lowercase Latin/digit runs and CJK runs, with script-aware orders (see
 * module docs). A run shorter than an order contributes nothing at that order;
 * a run of exactly the order's length contributes itself.
 * @param text - arbitrary text; case-folded before segmentation.
 * @returns the n-gram bag (duplicates preserved).
 */
export function characterNgrams(text: string): string[] {
  const grams: string[] = []
  const normalized = text.toLowerCase()
  for (const match of normalized.matchAll(/[a-z0-9]+|[㐀-鿿]+/g)) {
    const run = match[0]
    const orders = CJK_RUN.test(run) ? CJK_ORDERS : LATIN_ORDERS
    for (const n of orders) {
      for (let i = 0; i + n <= run.length; i++) grams.push(run.slice(i, i + n))
    }
  }
  return grams
}

/** Embed one text: hashed n-gram counts with sublinear tf, L2-normalized. */
function embedOne(text: string): number[] {
  const vector = new Array<number>(DIMENSIONS).fill(0)
  const counts = new Map<string, number>()
  for (const gram of characterNgrams(text)) counts.set(gram, (counts.get(gram) ?? 0) + 1)
  for (const [gram, count] of counts) {
    const bucket = fnv1a(gram) % DIMENSIONS
    vector[bucket] = vector[bucket]! + 1 + Math.log(count)
  }
  let norm = 0
  for (const value of vector) norm += value * value
  norm = Math.sqrt(norm)
  if (norm === 0) return vector
  return vector.map(value => value / norm)
}

/**
 * Build the built-in dependency-free character n-gram embedder.
 * @returns a deterministic local embedder; see the module documentation.
 */
export function ngramEmbedder(): MemoryEmbedder {
  return {
    kind: 'local-ngram',
    async embed(texts) {
      return texts.map(embedOne)
    },
  }
}
