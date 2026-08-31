/** Package-owned durable memory-write invariants. @module @deepseek-ai/dsh-memory-store/invariant */

import type { Context } from '@deepseek-ai/cordis'
import type { InvariantFailure, InvariantInstaller } from '@deepseek-ai/dsh-invariants'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import { MEMORY_WRITE_VERSION } from './runtime.ts'
import type { MemoryEntry, MemoryWritePayload, MemoryTier } from './types.ts'

const PACKAGE_NAME = '@deepseek-ai/dsh-memory-store'

/** Valid tier values as a runtime set. */
export const TIERS = new Set<MemoryTier>(['session', 'project', 'global'])

/**
 * Assert one memory entry is well-formed.
 * @param entry - the candidate entry.
 * @throws if id, tier, category, title, or content are missing or invalid.
 */
export function assertMemoryEntry(entry: MemoryEntry): void {
  if (typeof entry.id !== 'string' || entry.id.length === 0) {
    throw new Error('invalid memory entry: `id` must be a non-empty string')
  }
  if (!TIERS.has(entry.tier)) {
    throw new Error(`invalid memory entry: \`tier\` must be one of session|project|global, got ${entry.tier}`)
  }
  if (typeof entry.category !== 'string' || entry.category.trim().length === 0) {
    throw new Error('invalid memory entry: `category` must be a non-empty string')
  }
  if (typeof entry.title !== 'string' || entry.title.trim().length === 0) {
    throw new Error('invalid memory entry: `title` must be a non-empty string')
  }
  if (typeof entry.content !== 'string' || entry.content.trim().length === 0) {
    throw new Error('invalid memory entry: `content` must be a non-empty string')
  }
  if (!Array.isArray(entry.tags) || !entry.tags.every(tag => typeof tag === 'string')) {
    throw new Error('invalid memory entry: `tags` must be an array of strings')
  }
  if (typeof entry.createdAt !== 'string' || entry.createdAt.length === 0) {
    throw new Error('invalid memory entry: `createdAt` must be a non-empty ISO 8601 string')
  }
  if (entry.sessionId !== undefined && (typeof entry.sessionId !== 'string' || entry.sessionId.length === 0)) {
    throw new Error('invalid memory entry: `sessionId` must be a non-empty string when present')
  }
}

/** Validate one durable `memory/write` event before it reaches publication. */
function validateEvent(event: SessionEvent, fail: InvariantFailure): void {
  if (event.type !== 'memory/write') return
  const payload = event.data as Partial<MemoryWritePayload>
  if (payload.version !== MEMORY_WRITE_VERSION) {
    fail(`memory/write version ${String(payload.version)} is unsupported; expected ${String(MEMORY_WRITE_VERSION)}`)
  }
  const entry = payload.entry
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
    fail('memory/write entry must be an object')
  }
  try {
    assertMemoryEntry(entry as MemoryEntry)
  } catch (error: unknown) {
    /* v8 ignore next -- assertMemoryEntry throws Error instances for malformed durable data. */
    const message = error instanceof Error ? error.message : String(error)
    fail(`memory/write entry is invalid: ${message}`)
  }
}

/** Install validation for loaded and newly appended memory writes. */
const install: InvariantInstaller = Object.assign((ctx: Context, fail: InvariantFailure) => {
  for (const session of ctx.sessions.list()) {
    for (const event of session.events) validateEvent(event, fail)
  }
  ctx.on('internal/dispatch', (_mode, eventName, args) => {
    if (eventName !== 'session/event') return
    const event = (args as [Session, SessionEvent])[1]
    validateEvent(event, fail)
  }, { global: true })
}, { inject: ['sessions'] })

/**
 * Register the memory-store invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))

/** Cordis companion plugin name. */
export const name = 'memory-store-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']
