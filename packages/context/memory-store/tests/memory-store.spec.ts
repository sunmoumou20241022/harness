import { appendFile, mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { applyMemoriesProjection } from '../src/index.ts'
import {
  appendMemory, globalMemoryFile, mergeEntries, projectMemoryFile, readMemories,
} from '../src/persistence.ts'
import {
  entryEmbeddingText, hybridSearch, lexicalRank, reciprocalRankFusion, tokenize,
} from '../src/retrieval.ts'
import type { MemoryEmbedder } from '../src/retrieval.ts'
import { characterNgrams, ngramEmbedder } from '../src/embedder.ts'
import type { MemoryEntry } from '../src/types.ts'
import { memoryWritePayload, MEMORY_WRITE_VERSION } from '../src/runtime.ts'
import { assertMemoryEntry } from '../src/invariant.ts'
import { MemoryId } from '../src/brand.ts'

function makeEntry(overrides: Omit<Partial<MemoryEntry>, 'id'> & { id?: string } = {}): MemoryEntry {
  const entry: MemoryEntry = {
    tier: 'session',
    category: 'test',
    title: 'Test entry',
    content: 'Test content',
    tags: [],
    createdAt: new Date().toISOString(),
    ...overrides,
    id: MemoryId(overrides.id ?? `mem-test-${crypto.randomUUID()}`),
  }
  assertMemoryEntry(entry)
  return entry
}

function memoryEvent(entry: MemoryEntry): SessionEvent {
  return { type: 'memory/write', data: memoryWritePayload(entry) } as never
}

function turnStartEvent(turn: number): SessionEvent {
  return { type: 'turn/start', data: { turn } } as never
}

describe('memory-store projection', () => {
  it('returns null when no memory events exist', () => {
    expect(applyMemoriesProjection(null, { type: 'step/start', data: { turn: 1, step: 1 } } as never)).toBeNull()
  })

  it('appends a session-tier memory entry', () => {
    const entry = makeEntry({ tier: 'session', title: 'My decision' })
    const result = applyMemoriesProjection(null, memoryEvent(entry))
    expect(result).toHaveLength(1)
    expect(result?.[0]?.title).toBe('My decision')
  })

  it('clears session-tier entries on turn/start', () => {
    const session1 = makeEntry({ tier: 'session', title: 'Task context' })
    const project1 = makeEntry({ tier: 'project', title: 'Project decision' })
    let state: MemoryEntry[] | null = null
    state = applyMemoriesProjection(state, memoryEvent(session1))
    state = applyMemoriesProjection(state, memoryEvent(project1))
    expect(state).toHaveLength(2)
    state = applyMemoriesProjection(state, turnStartEvent(2))
    expect(state).toHaveLength(1)
    expect(state?.[0]?.tier).toBe('project')
  })

  it('keeps global entries across turn/start', () => {
    const global1 = makeEntry({ tier: 'global', title: 'User preference' })
    let state: MemoryEntry[] | null = null
    state = applyMemoriesProjection(state, memoryEvent(global1))
    state = applyMemoriesProjection(state, turnStartEvent(2))
    expect(state).toHaveLength(1)
    expect(state?.[0]?.tier).toBe('global')
  })

  it('replaces entry with same id', () => {
    const entry = makeEntry({ id: 'mem-same', title: 'Original' })
    const updated = makeEntry({ id: 'mem-same', title: 'Updated' })
    let state: MemoryEntry[] | null = null
    state = applyMemoriesProjection(state, memoryEvent(entry))
    state = applyMemoriesProjection(state, memoryEvent(updated))
    expect(state).toHaveLength(1)
    expect(state?.[0]?.title).toBe('Updated')
  })
})

describe('memory-store invariant', () => {
  it('accepts a well-formed entry', () => {
    expect(() => assertMemoryEntry(makeEntry())).not.toThrow()
  })

  it('rejects empty id', () => {
    expect(() => assertMemoryEntry(makeEntry({ id: '' }))).toThrow('id')
  })

  it('rejects invalid tier', () => {
    expect(() => assertMemoryEntry(makeEntry({ tier: 'invalid' as never }))).toThrow('tier')
  })

  it('rejects empty title', () => {
    expect(() => assertMemoryEntry(makeEntry({ title: '  ' }))).toThrow('title')
  })

  it('rejects empty content', () => {
    expect(() => assertMemoryEntry(makeEntry({ content: '' }))).toThrow('content')
  })
})

describe('memory-store runtime', () => {
  it('wraps an entry in a versioned payload', () => {
    const entry = makeEntry()
    const payload = memoryWritePayload(entry)
    expect(payload.version).toBe(MEMORY_WRITE_VERSION)
    expect(payload.entry).toBe(entry)
  })
})

describe('memory-store persistence', () => {
  let dir: string

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), 'dsh-memory-store-'))
  })

  afterEach(async () => {
    await rm(dir, { recursive: true, force: true })
  })

  it('round-trips appended entries sorted by creation time', async () => {
    const file = globalMemoryFile(dir)
    const later = makeEntry({ tier: 'global', title: 'Later', createdAt: '2026-01-02T00:00:00.000Z' })
    const earlier = makeEntry({ tier: 'global', title: 'Earlier', createdAt: '2026-01-01T00:00:00.000Z' })
    await appendMemory(file, later)
    await appendMemory(file, earlier)
    const entries = await readMemories(file, 'global')
    expect(entries.map(e => e.title)).toEqual(['Earlier', 'Later'])
  })

  it('yields empty for a missing file and filters out foreign tiers', async () => {
    const file = projectMemoryFile(dir, '/workspace/alpha')
    expect(await readMemories(file, 'project')).toEqual([])
    await appendMemory(file, makeEntry({ tier: 'global' }))
    expect(await readMemories(file, 'project')).toEqual([])
  })

  it('keys project files by cwd hash: distinct workspaces never share a file', () => {
    expect(projectMemoryFile(dir, '/workspace/alpha')).not.toBe(projectMemoryFile(dir, '/workspace/beta'))
    expect(projectMemoryFile(dir, '/workspace/alpha')).toMatch(/projects\/[0-9a-f]{16}\.jsonl$/)
    expect(globalMemoryFile(dir)).toBe(join(dir, 'memory', 'global.jsonl'))
  })

  it('folds duplicate ids with the last line winning', async () => {
    const file = globalMemoryFile(dir)
    await appendMemory(file, makeEntry({ id: 'mem-dup', tier: 'global', title: 'Original' }))
    await appendMemory(file, makeEntry({ id: 'mem-dup', tier: 'global', title: 'Updated' }))
    const entries = await readMemories(file, 'global')
    expect(entries).toHaveLength(1)
    expect(entries[0]?.title).toBe('Updated')
  })

  it('tolerates a torn final line but fails loud on mid-file corruption', async () => {
    const file = globalMemoryFile(dir)
    await appendMemory(file, makeEntry({ tier: 'global', title: 'Good' }))
    await appendFile(file, '{"version":1,"entry":{"id":"torn', 'utf8')
    const warnings: string[] = []
    const entries = await readMemories(file, 'global', message => { warnings.push(message) })
    expect(entries.map(e => e.title)).toEqual(['Good'])
    expect(warnings).toHaveLength(1)

    await appendFile(file, '\nnot-json\n', 'utf8')
    await appendMemory(file, makeEntry({ tier: 'global', title: 'After corruption' }))
    await expect(readMemories(file, 'global')).rejects.toThrow('not valid JSON')
  })

  it('rejects valid non-object records even when they are final lines', async () => {
    const file = globalMemoryFile(dir)
    await appendMemory(file, makeEntry({ tier: 'global', title: 'Good' }))
    await appendFile(file, '42\n', 'utf8')
    await expect(readMemories(file, 'global')).rejects.toThrow('not an object record')
  })

  it('skips entries that fail validation without dropping the rest', async () => {
    const file = globalMemoryFile(dir)
    await appendMemory(file, makeEntry({ tier: 'global', title: 'Valid' }))
    await appendFile(
      file,
      `${JSON.stringify({ version: 1, entry: { ...makeEntry({ tier: 'global' }), title: '   ' } })}\n`,
      'utf8',
    )
    await appendMemory(file, makeEntry({ tier: 'global', title: 'Also valid' }))
    const warnings: string[] = []
    const entries = await readMemories(file, 'global', message => { warnings.push(message) })
    expect(entries.map(e => e.title)).toEqual(['Valid', 'Also valid'])
    expect(warnings).toHaveLength(1)
  })

  it('merges disk and session entries: session wins on id, order is chronological', () => {
    const shared = makeEntry({ id: 'mem-shared', tier: 'global', title: 'From disk', createdAt: '2026-01-01T00:00:00.000Z' })
    const disk = [
      shared,
      makeEntry({ tier: 'global', title: 'Disk only', createdAt: '2026-01-02T00:00:00.000Z' }),
    ]
    const session = [
      makeEntry({ id: 'mem-shared', tier: 'global', title: 'From session', createdAt: '2026-01-01T00:00:00.000Z' }),
      makeEntry({ tier: 'global', title: 'Session only', createdAt: '2026-01-03T00:00:00.000Z' }),
    ]
    const merged = mergeEntries(session, disk)
    expect(merged.map(e => e.title)).toEqual(['From session', 'Disk only', 'Session only'])
  })
})

describe('memory-store retrieval: tokenizer', () => {
  it('splits Latin words case-insensitively', () => {
    expect(tokenize('Sandbox Mode, sandbox-mode!')).toEqual(['sandbox', 'mode', 'sandbox', 'mode'])
  })

  it('segments CJK runs into bigrams and keeps lone characters', () => {
    expect(tokenize('记忆系统')).toEqual(['记忆', '忆系', '系统'])
    expect(tokenize('图')).toEqual(['图'])
  })

  it('handles mixed scripts and numbers', () => {
    // Two-pass segmentation: Latin/digit words first, CJK runs after; the
    // scorer treats tokens as an unordered bag.
    expect(tokenize('DSH 的 turn 3')).toEqual(['dsh', 'turn', '3', '的'])
  })
})

describe('memory-store retrieval: lexical ranking', () => {
  it('excludes entries sharing no query token', () => {
    const hit = makeEntry({ title: '记忆存储设计方案', content: '决定了三层结构' })
    const miss = makeEntry({ title: '终端渲染', content: '虚拟滚动优化' })
    const ranked = lexicalRank([hit, miss], tokenize('记忆 方案'))
    expect(ranked.map(s => s.entry.title)).toEqual(['记忆存储设计方案'])
    expect(ranked[0]?.score).toBeGreaterThan(0)
  })

  it('ranks a title match above a body-only match', () => {
    const titleHit = makeEntry({ title: '沙箱模式', content: '无关正文' })
    const bodyHit = makeEntry({ title: '别的东西', content: '沙箱模式的细节说明' })
    const ranked = lexicalRank([bodyHit, titleHit], tokenize('沙箱'))
    expect(ranked[0]?.entry.title).toBe('沙箱模式')
  })

  it('finds Chinese memories through reworded queries via shared bigrams', () => {
    const entry = makeEntry({ title: '工具失败透明化的修复决定', content: '打错工具名要返回可见错误' })
    const ranked = lexicalRank([entry], tokenize('工具名打错了怎么办'))
    expect(ranked).toHaveLength(1)
  })
})

describe('memory-store retrieval: fusion', () => {
  it('boosts entries both rankings agree on, best first', () => {
    const a = makeEntry({ id: 'mem-a', title: 'A' })
    const b = makeEntry({ id: 'mem-b', title: 'B' })
    const c = makeEntry({ id: 'mem-c', title: 'C' })
    const fused = reciprocalRankFusion([a, b], [b, c])
    // b appears in both lists (rank 2 + rank 1); a and c appear once each.
    expect(fused.map(s => s.entry.id)).toEqual(['mem-b', 'mem-a', 'mem-c'])
    expect(fused[0]?.score).toBeGreaterThan(fused[1]?.score ?? 0)
  })

  it('returns empty when every ranking is empty', () => {
    expect(reciprocalRankFusion([], [])).toEqual([])
  })
})

describe('memory-store retrieval: hybrid search', () => {
  const entries = [
    makeEntry({ id: 'mem-old', title: 'Oldest note', content: 'sandbox rules', createdAt: '2026-01-01T00:00:00.000Z' }),
    makeEntry({ id: 'mem-new', title: 'Newest note', content: 'about terminals', createdAt: '2026-01-02T00:00:00.000Z' }),
  ]

  it('browses chronologically when the query is empty', async () => {
    const results = await hybridSearch(entries, '   ', { topK: 10 })
    expect(results.map(s => s.entry.id)).toEqual(['mem-old', 'mem-new'])
  })

  it('returns lexical matches without an embedder, capped to top-K', async () => {
    const results = await hybridSearch(entries, 'sandbox', { topK: 10 })
    expect(results.map(s => s.entry.id)).toEqual(['mem-old'])
    const capped = await hybridSearch(entries, 'note', { topK: 1 })
    expect(capped).toHaveLength(1)
  })

  it('fuses retrievers that each find a different entry', async () => {
    // Lexical "sandbox rules" matches only mem-old; the fake vector space
    // puts only mem-new near the query. Fusion must surface BOTH finds —
    // each source contributes entries the other never saw.
    const embedder: MemoryEmbedder = {
      kind: 'test-embedder',
      async embed(texts) {
        // texts[0] is the query; texts[1..] follow the entries array order.
        return texts.map((_text, index) => (index === 1 ? [1, 0] : [0, 1]))
      },
    }
    const results = await hybridSearch(entries, 'sandbox rules', { embedder, topK: 10 })
    expect(results.map(s => s.entry.id)).toEqual(['mem-old', 'mem-new'])
    for (const scored of results) expect(scored.score).toBeGreaterThan(0)
  })

  it('rejects an embedder that returns the wrong vector count', async () => {
    const embedder: MemoryEmbedder = {
      kind: 'broken-embedder',
      async embed(_texts) { return [] },
    }
    await expect(hybridSearch(entries, 'anything', { embedder, topK: 10 })).rejects.toThrow('broken-embedder')
  })

  it('renders title-first embedding text', () => {
    expect(entryEmbeddingText(makeEntry({ title: 'T', content: 'C', tags: ['x'] }))).toBe('T\nC\nx')
    // Spread-built bare entry skips makeEntry's non-empty validation: the
    // filter under test is entryEmbeddingText's, not the invariant's.
    const bare = makeEntry({ title: 'T', content: 'placeholder' })
    expect(entryEmbeddingText({ ...bare, content: '', tags: [] } as MemoryEntry)).toBe('T')
  })
})

describe('memory-store retrieval: built-in n-gram embedder', () => {
  it('produces equal-width L2-normalized vectors; empty text stays zero', async () => {
    const embedder = ngramEmbedder()
    expect(embedder.kind).toBe('local-ngram')
    const [rich, empty] = await embedder.embed(['searxng search', ''])
    expect(rich).toHaveLength(512)
    expect(empty).toHaveLength(512)
    const norm = Math.sqrt(rich!.reduce((sum, value) => sum + value * value, 0))
    expect(norm).toBeCloseTo(1, 6)
    expect(empty!.every(value => value === 0)).toBe(true)
  })

  it('extracts script-aware n-grams: Latin 3-grams, CJK 2- and 3-grams', () => {
    expect(characterNgrams('SearXNG')).toEqual(['sea', 'ear', 'arx', 'rxn', 'xng'])
    // CJK runs carry both orders so a two-character query still overlaps a
    // longer phrase sharing those two characters.
    expect(characterNgrams('记忆库')).toEqual(['记忆', '忆库', '记忆库'])
    expect(characterNgrams('记忆')).toEqual(['记忆'])
    expect(characterNgrams('DSH 记忆系统')).toEqual([
      'dsh', '记忆', '忆系', '系统', '记忆系', '忆系统',
    ])
  })

  it('finds a typo query the exact lexical half structurally misses', async () => {
    // 'seraxng serch fail' shares NO whole token with the entry — lexical
    // ranking returns nothing — but 'seraxng'/'searxng', 'serch'/'search',
    // 'fail'/'failures' share most n-grams, so the vector half finds it and
    // fusion surfaces the entry. This is the recall the built-in embedder buys.
    const entry = makeEntry({
      id: 'mem-typo',
      title: 'searxng search failures are silent',
      content: 'the query strategy and the typo hid the failure from the user',
    })
    const query = 'seraxng serch fail'
    expect(lexicalRank([entry], tokenize(query))).toEqual([])
    const lexicalOnly = await hybridSearch([entry], query, { topK: 10 })
    expect(lexicalOnly).toEqual([])
    const hybrid = await hybridSearch([entry], query, { embedder: ngramEmbedder(), topK: 10 })
    expect(hybrid.map(s => s.entry.id)).toEqual(['mem-typo'])
    expect(hybrid[0]?.score).toBeGreaterThan(0)
  })

  it('finds a short Chinese query inside a longer remembered phrase', async () => {
    // The query is a bare two-character word; the entry only ever contains it
    // inside a four-character phrase, so no whole token and no 3-gram overlaps
    // — the 2-gram order is what keeps this reachable.
    const entry = makeEntry({
      id: 'mem-cjk',
      title: '记忆系统的三层结构',
      content: '会话层、项目层、全局层的划分依据',
    })
    const query = '记忆'
    const vectorOnly = await hybridSearch([entry], query, { embedder: ngramEmbedder(), topK: 10 })
    expect(vectorOnly.map(s => s.entry.id)).toEqual(['mem-cjk'])
  })
})
