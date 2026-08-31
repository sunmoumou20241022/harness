/**
 * Opaque brand for memory-entry identity.
 * @module @deepseek-ai/dsh-memory-store/brand
 */

import type { Branded } from '@deepseek-ai/dsh-brand'

/** Opaque identity of one memory entry. */
export type MemoryId = Branded<'MemoryId'>

/**
 * Brand a serialized memory identity after its owning boundary validates it.
 * @param id - validated serialized identity.
 * @returns the branded memory identity.
 */
export function MemoryId(id: string): MemoryId {
  return id as MemoryId
}
