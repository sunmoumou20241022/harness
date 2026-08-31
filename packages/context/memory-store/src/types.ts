/**
 * Pure types of the memory-store domain: the ONE home of the `memory/write`
 * SessionEventMap declaration, the `memories` SessionProjectionMap
 * declaration, and the `memory-store` MessageSourceMap declaration.
 *
 * @module @deepseek-ai/dsh-memory-store/types
 */

import type { SessionId } from '@deepseek-ai/dsh-session'
import type { MemoryId } from './brand.ts'

export type { MemoryId } from './brand.ts'

/** Memory tier: how long a memory lives and how far it reaches. */
export type MemoryTier = 'session' | 'project' | 'global'

/**
 * One immutable memory entry. Session-tier memories are cleared on turn/start
 * (like todos); project and global memories persist across turns and sessions.
 */
export interface MemoryEntry {
  /** Opaque memory identity. */
  readonly id: MemoryId
  /** How long this memory lives and how far it reaches. */
  readonly tier: MemoryTier
  /** Semantic category for grouping (e.g. "decision", "error", "context", "preference"). */
  readonly category: string
  /** Short human-readable title for index display. */
  readonly title: string
  /** Full memory content. */
  readonly content: string
  /** Tags for keyword search. */
  readonly tags: readonly string[]
  /** ISO 8601 timestamp of creation. */
  readonly createdAt: string
  /** Session that created this entry; undefined for global memories loaded externally. */
  readonly sessionId?: SessionId
}

/**
 * Index header summarising one tier. Injected before model-visible history so
 * the agent knows what memories exist without reading every entry.
 */
export interface MemoryIndex {
  /** The tier this index covers. */
  readonly tier: MemoryTier
  /** Number of entries in this tier. */
  readonly count: number
  /** One-line summaries (title + category) of the most recent entries. */
  readonly entries: readonly { readonly id: MemoryId; readonly category: string; readonly title: string }[]
}

/** Payload of the durable `memory/write` session event. */
export interface MemoryWritePayload {
  /** Version of this payload shape. */
  readonly version: number
  /** The memory entry being recorded. */
  readonly entry: MemoryEntry
}

/** Message source for memory-store context injection. */
export interface MemoryStoreSource {
  readonly kind: 'memory-store'
}

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'memory-store': MemoryStoreSource
  }
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /**
     * One memory entry recorded by the agent. Log-only UI state; latest writes
     * fold into the `memories` projection. Session-tier entries are cleared on
     * `turn/start`; project and global entries persist.
     */
    'memory/write': MemoryWritePayload
  }
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /**
     * All memory entries currently visible to this session, grouped by tier.
     * Session-tier entries are cleared on turn/start; project and global
     * entries persist across turns. Null before the first write.
     */
    memories: MemoryEntry[] | null
  }
}
