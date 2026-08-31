/**
 * Three-tier memory store: session, project, and global memories with index
 * headers, keyword search, and step-boundary context injection.
 *
 * The agent writes memories through the `memory_write` tool; the `memory_search`
 * tool retrieves entries by tier, category, tag, or keyword. Before each step,
 * an index header summarising active memories is injected so the agent knows
 * what it has recorded without flooding context.
 *
 * @module @deepseek-ai/dsh-memory-store
 */

import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { z as zod } from 'zod'
import type { ZodType } from 'zod'
import z from '@deepseek-ai/schemastery'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import type { UserMessage } from '@deepseek-ai/dsh-session'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session-projection'
import { defineTool } from '@deepseek-ai/dsh-tools'
import { MemoryId } from './brand.ts'
import { assertMemoryEntry } from './invariant.ts'
import { ngramEmbedder } from './embedder.ts'
import {
  appendMemory, globalMemoryFile, mergeEntries, projectMemoryFile, readMemories,
} from './persistence.ts'
import { hybridSearch } from './retrieval.ts'
import type { MemoryEmbedder, ScoredEntry } from './retrieval.ts'
import { memoryWritePayload } from './runtime.ts'
import type { MemoryEntry, MemoryIndex, MemoryTier, MemoryWritePayload } from './types.ts'

export { assertMemoryEntry } from './invariant.ts'
export { memoryWritePayload, MEMORY_WRITE_VERSION } from './runtime.ts'
export { characterNgrams, ngramEmbedder } from './embedder.ts'
export {
  appendMemory, globalMemoryFile, mergeEntries, projectMemoryFile, readMemories,
} from './persistence.ts'
export {
  entryEmbeddingText, hybridSearch, lexicalRank, reciprocalRankFusion, tokenize,
} from './retrieval.ts'
export type { MemoryEmbedder, ScoredEntry, HybridSearchOptions } from './retrieval.ts'
export type { MemoryEntry, MemoryIndex, MemoryTier, MemoryWritePayload, MemoryId, MemoryStoreSource } from './types.ts'

/** Cordis plugin name used by Loader diagnostics. */
export const name = 'memory-store'
/** Memory tools need the tool registry. */
export const inject = ['tools']

/** Maximum number of index entries to show in the injected context header. */
const MAX_INDEX_ENTRIES = 20

/** Maximum content length per memory entry. */
const MAX_CONTENT_LENGTH = 4096

/** Zod schema for the `memories` projection. */
const memoriesProjectionSchema: ZodType<MemoryEntry[] | null> = zod.union([
  zod.array(zod.object({
    id: zod.string(),
    tier: zod.union([zod.literal('session'), zod.literal('project'), zod.literal('global')]),
    category: zod.string(),
    title: zod.string(),
    content: zod.string(),
    tags: zod.array(zod.string()),
    createdAt: zod.string(),
    sessionId: zod.string().optional(),
  })),
  zod.null(),
]) as ZodType<MemoryEntry[] | null>

/**
 * Fold one event into the memories projection.
 * Session-tier entries are cleared on turn/start; project and global entries persist.
 * @param state - preceding projection state, or null before the first memory write.
 * @param event - durable session event to apply.
 * @returns the next projection state, or null when no entries remain.
 */
export function applyMemoriesProjection(state: MemoryEntry[] | null, event: SessionEvent): MemoryEntry[] | null {
  if (event.type === 'turn/start') {
    if (state === null) return null
    const persisted = state.filter(e => e.tier !== 'session')
    return persisted.length === 0 ? null : persisted
  }
  if (event.type === 'memory/write') {
    const entry = (event.data as MemoryWritePayload).entry
    const current = state ?? []
    const without = current.filter(e => e.id !== entry.id)
    return [...without, entry]
  }
  return state
}

/** Check whether a pending user message is a memory-store injection. */
function isMemoryContext(message: UserMessage): boolean {
  return message.source.kind === 'memory-store'
}

/** Build the index header for one tier. */
function buildIndex(entries: readonly MemoryEntry[], tier: MemoryTier): MemoryIndex {
  const tierEntries = entries.filter(e => e.tier === tier)
  const recent = tierEntries.slice(-MAX_INDEX_ENTRIES)
  return {
    tier,
    count: tierEntries.length,
    entries: recent.map(e => ({ id: e.id, category: e.category, title: e.title })),
  }
}

/** Render the memory index as a compact context message. */
function renderIndexMessage(entries: readonly MemoryEntry[]): UserMessage {
  const tiers: MemoryTier[] = ['session', 'project', 'global']
  const indexes = tiers.map(t => buildIndex(entries, t)).filter(idx => idx.count > 0)
  if (indexes.length === 0) {
    return createUserMessage({
      content: [{ type: 'text', text: '[Memory] No active memories.' }],
      source: { kind: 'memory-store' },
    })
  }
  const lines: string[] = ['[Memory Index]']
  for (const idx of indexes) {
    lines.push(`  ${idx.tier} (${idx.count}):`)
    for (const e of idx.entries) {
      lines.push(`    [${e.category}] ${e.title} (${e.id})`)
    }
  }
  lines.push(
    'Memories are prior reference material: they may be stale and never override the current user request or verified current state.',
    'Use memory_search to retrieve full content.',
  )
  return createUserMessage({
    content: [{ type: 'text', text: lines.join('\n') }],
    source: { kind: 'memory-store' },
  })
}

/** Fold a session's durable events into the live memory list (replace by id). */
function foldSessionEntries(events: Iterable<SessionEvent>): MemoryEntry[] {
  let entries: MemoryEntry[] = []
  for (const event of events) {
    const result = applyMemoriesProjection(entries.length === 0 ? null : entries, event)
    entries = result ?? []
  }
  return entries
}

/**
 * Load persisted memories for one workspace: the global file plus this cwd's
 * project file. Read failures (other than absence) propagate to the caller,
 * which decides between failing the operation (search) and degrading to
 * session-only entries (index injection).
 * @param baseDir - resolved harness home holding `memory/`.
 * @param cwd - absolute session workspace root; undefined loads global only.
 * @returns merged disk entries ordered by creation time.
 */
async function loadDiskEntries(baseDir: string, cwd: string | undefined): Promise<MemoryEntry[]> {
  const globalEntries = await readMemories(globalMemoryFile(baseDir), 'global')
  if (cwd === undefined) return globalEntries
  const projectEntries = await readMemories(projectMemoryFile(baseDir, cwd), 'project')
  return mergeEntries([], globalEntries, projectEntries)
}

/** Plugin configuration. */
export interface Config {
  /** Whether to inject the memory index before each step. Default: true. */
  injectIndex?: boolean
  /** Maximum number of entries returned by memory_search. Default: 10. */
  maxSearchResults?: number
  /**
   * Persist project- and global-tier memories under the harness home so later
   * sessions can recall them. Default: true. Session tier never touches disk.
   */
  persist?: boolean
  /**
   * Built-in vector embedder activating the fuzzy half of hybrid search.
   * "ngram" (default) uses the dependency-free character n-gram embedder — no
   * network or model — to recover typos and overlapping phrases the exact
   * lexical half misses; "none" selects lexical-only search. A programmatic
   * {@link MemoryStoreServices} embedder always wins over this setting.
   */
  embedder?: 'ngram' | 'none'
  /** Explicit harness-home override; defaults to `$DSH_HOME` or `~/.dsh`. */
  dshHome?: string
}

/** Fully materialized memory-store policy used after config defaults are applied. */
interface ResolvedConfig {
  readonly injectIndex: boolean
  readonly maxSearchResults: number
  readonly persist: boolean
  readonly embedder: 'ngram' | 'none'
  readonly dshHome?: string
}

/** Schemastery configuration for the memory-store plugin. */
export const Config: z<Config> = z.object({
  injectIndex: z.boolean().default(true),
  maxSearchResults: z.number().step(1).min(1).default(10),
  persist: z.boolean().default(true),
  embedder: z.union(['ngram', 'none'] as const).default('ngram'),
  dshHome: z.string(),
})

/**
 * Programmatic composition surface: values the YAML config cannot express.
 * The cordis loader always calls {@link apply} without them; a deployment
 * composing the plugin in TypeScript may pass an embedder to activate the
 * vector half of hybrid search.
 */
export interface MemoryStoreServices {
  /** Embedding provider for the vector half of hybrid retrieval. */
  readonly embedder?: MemoryEmbedder | undefined
}

/**
 * Register the memory-store plugin: session projection, memory_write tool,
 * memory_search tool, and step-boundary context injection.
 * @param ctx - plugin context carrying the tool registry.
 * @param config - deployment memory policy.
 */
export function apply(
  ctx: Context,
  config?: Config,
  services?: MemoryStoreServices,
): void {
  const resolved: ResolvedConfig = {
    injectIndex: config?.injectIndex ?? true,
    maxSearchResults: config?.maxSearchResults ?? 10,
    persist: config?.persist ?? true,
    embedder: config?.embedder ?? 'ngram',
    // Conditional spread keeps the property ABSENT when unset, satisfying
    // exactOptionalPropertyTypes (no explicit `undefined` assignment).
    ...(config?.dshHome !== undefined ? { dshHome: config.dshHome } : {}),
  }
  // A programmatic embedder wins; the built-in n-gram embedder keeps the
  // vector half of hybrid search on by default, zero dependencies.
  const embedder = services?.embedder
    ?? (resolved.embedder === 'ngram' ? ngramEmbedder() : undefined)
  const memoryHome = resolveDshHome(resolved.dshHome)

  ctx.inject(['sessionProjections'], (projectionCtx) => {
    projectionCtx.sessionProjections.register<'memories', MemoryEntry[] | null>({
      key: 'memories',
      schema: memoriesProjectionSchema,
      init: () => null,
      apply: applyMemoriesProjection,
      view: state => state,
      stateVersion: 1,
    })
  })

  // --- memory_write tool ---
  ctx.tools.register(defineTool({
    name: 'memory_write',
    description:
      'Write a memory entry to one of three tiers: "session" (cleared each turn, '
      + 'for current-task context), "project" (persists across sessions in this '
      + 'workspace), or "global" (persists across all sessions and workspaces). '
      + 'Project and global entries are saved to disk and reloaded by future '
      + 'sessions. Use this to record decisions, errors, context, preferences, '
      + 'or any fact worth remembering. Each entry gets an index header so you '
      + 'can find it later.',
    parameters: {
      tier: {
        type: 'string',
        required: true,
        enum: ['session', 'project', 'global'],
        description: 'Memory tier: session (current task), project (cross-turn), global (cross-project).',
      },
      category: {
        type: 'string',
        required: true,
        description: 'Semantic category: e.g. "decision", "error", "context", "preference", "fact".',
      },
      title: {
        type: 'string',
        required: true,
        description: 'Short title for index display (max 100 chars).',
      },
      content: {
        type: 'string',
        required: true,
        description: 'Full memory content (max 4096 chars).',
      },
      tags: {
        type: 'array',
        items: { type: 'string' },
        description: 'Optional tags for keyword search.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          id: { type: 'string', required: true },
          tier: { type: 'string', required: true },
          title: { type: 'string', required: true },
          message: { type: 'string', required: true },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: `Memory saved [${value.tier}]: ${value.title} (${value.id})`,
      }],
    },
    async execute(args, exec) {
      if (!exec.agent) {
        throw new Error('memory_write requires an owning agent session')
      }
      const tier = args.tier as MemoryTier
      const title = String(args.title).trim().slice(0, 100)
      const content = String(args.content).trim().slice(0, MAX_CONTENT_LENGTH)
      const category = String(args.category).trim()
      const tags: string[] = Array.isArray(args.tags) ? args.tags.map(String) : []
      if (title.length === 0) throw new Error('memory_write: title must be non-empty')
      if (content.length === 0) throw new Error('memory_write: content must be non-empty')

      const entry: MemoryEntry = {
        id: MemoryId(`mem-${randomUUID()}`),
        tier,
        category,
        title,
        content,
        tags,
        createdAt: new Date().toISOString(),
        sessionId: exec.agent.session.id,
      }
      assertMemoryEntry(entry)
      exec.agent.session.append('memory/write', memoryWritePayload(entry))
      // The session event is already durable — this session sees the entry
      // regardless of what happens next. Disk sync only serves FUTURE sessions,
      // so its failure degrades to a note in the result, never a tool error.
      let persisted = ''
      if (resolved.persist && tier !== 'session') {
        const cwd = exec.agent.session.header.cwd
        if (tier === 'project' && cwd === undefined) {
          persisted = ' (not persisted: session has no workspace cwd)'
        } else {
          const file = tier === 'global'
            ? globalMemoryFile(memoryHome)
            : projectMemoryFile(memoryHome, cwd!)
          try {
            await appendMemory(file, entry)
          } catch (error) {
            persisted = ` (disk sync failed: ${error instanceof Error ? error.message : String(error)})`
          }
        }
      }
      return {
        id: entry.id,
        tier: entry.tier,
        title: entry.title,
        message: `Memory saved to ${entry.tier} tier${persisted}`,
      }
    },
    presentCall: args => ({
      card: 'generic',
      title: `Write memory [${args.tier}]`,
      kind: 'other',
      rawInput: { category: args.category, title: args.title },
    }),
  }))

  // --- memory_search tool ---
  ctx.tools.register(defineTool({
    name: 'memory_search',
    description:
      'Search memory entries with hybrid retrieval: ranked keyword matching '
      + '(Chinese and English) fused with fuzzy character-level vector '
      + 'similarity, so typos and overlapping phrases can still match. Filter '
      + 'by tier, category, or tag first; the query then RANKS the surviving entries '
      + 'instead of hard-filtering. Session tier covers the current task; '
      + 'project tier covers earlier sessions in this workspace; global tier '
      + 'covers all workspaces.',
    parameters: {
      tier: {
        type: 'string',
        enum: ['session', 'project', 'global'],
        description: 'Filter by tier. Omit to search all tiers.',
      },
      category: {
        type: 'string',
        description: 'Filter by exact category match.',
      },
      tag: {
        type: 'string',
        description: 'Filter by tag (entries containing this tag).',
      },
      query: {
        type: 'string',
        description: 'Free-text query. Entries are RANKED by relevance (not substring-filtered); omit to browse the newest entries.',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          results: {
            type: 'array',
            required: true,
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string', required: true },
                tier: { type: 'string', required: true },
                category: { type: 'string', required: true },
                title: { type: 'string', required: true },
                content: { type: 'string', required: true },
                tags: { type: 'array', items: { type: 'string' } },
                createdAt: { type: 'string', required: true },
                score: { type: 'number', description: 'Relevance score; present only when a query ranked the results.' },
              },
            },
          },
          count: { type: 'integer', required: true },
        },
      },
      render: (_args, value) => [{
        type: 'text',
        text: `Memory search: ${value.count} result(s)`,
      }],
    },
    async execute(args, exec) {
      if (!exec.agent) {
        throw new Error('memory_search requires an owning agent session')
      }
      const session = exec.agent.session
      const sessionEntries = foldSessionEntries(session.events)
      // Session-only queries never touch disk: no I/O, and a corrupt store
      // cannot break the one tier that lives entirely in this session.
      let all = sessionEntries
      if (resolved.persist && args.tier !== 'session') {
        try {
          const disk = await loadDiskEntries(memoryHome, session.header.cwd)
          all = mergeEntries(sessionEntries, disk)
        } catch (error) {
          throw new Error(
            `memory_search: persisted memory store unavailable: ${error instanceof Error ? error.message : String(error)}`,
          )
        }
      }

      let candidates = all
      if (args.tier !== undefined) {
        candidates = candidates.filter(e => e.tier === args.tier)
      }
      if (args.category !== undefined) {
        candidates = candidates.filter(e => e.category === args.category)
      }
      if (args.tag !== undefined) {
        candidates = candidates.filter(e => e.tags.includes(String(args.tag)))
      }
      const query = args.query === undefined ? '' : String(args.query)
      const ranked = await hybridSearch(candidates, query, {
        embedder,
        topK: resolved.maxSearchResults,
      })
      const includeScore = query.trim() !== ''
      return {
        results: ranked.map((scored: ScoredEntry) => ({
          id: scored.entry.id,
          tier: scored.entry.tier,
          category: scored.entry.category,
          title: scored.entry.title,
          content: scored.entry.content,
          tags: [...scored.entry.tags],
          createdAt: scored.entry.createdAt,
          ...(includeScore ? { score: scored.score } : {}),
        })),
        count: ranked.length,
      }
    },
    presentCall: args => ({
      card: 'generic',
      title: 'Search memory',
      kind: 'search',
      rawInput: args,
    }),
  }))

  // --- Step-boundary context injection ---
  if (resolved.injectIndex) {
    const projectionLifecycle = new AbortController()
    ctx.effect(
      () => () => {
        projectionLifecycle.abort(new Error('memory-store disposed'))
      },
      'memory-store.projectionLifecycle',
    )

    ctx.on('agent/pre-step', async (
      { agent, signal }: { agent: Agent; signal: AbortSignal },
      next: () => Promise<PreStepDecision>,
    ): Promise<PreStepDecision> => {
      const decision = await next()
      signal.throwIfAborted()
      if (decision.kind === 'reject') return decision

      const session = agent.session
      let entries = foldSessionEntries(session.events)
      if (resolved.persist) {
        try {
          const disk = await loadDiskEntries(memoryHome, session.header.cwd)
          entries = mergeEntries(entries, disk)
        } catch (error) {
          // Corrupt or unreadable store must not break the loop: degrade to
          // session-only memories and surface the failure in the log.
          ctx.logger.warn(
            'memory-store: persisted memories unavailable: %s',
            error instanceof Error ? error.message : String(error),
          )
        }
      }
      const pending = agent.inbox.nextStep.filter(isMemoryContext)
      for (const msg of pending) agent.inbox.remove(msg.id)
      if (entries.length === 0) return decision

      const indexMessage = renderIndexMessage(entries)
      agent.inbox.prepend('next-step', indexMessage)
      return decision
    })
  }
}
