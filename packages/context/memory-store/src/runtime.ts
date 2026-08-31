/** Runtime constructors and version constants for memory entries. */

/** Version of the `memory/write` durable payload. */
export const MEMORY_WRITE_VERSION = 1

/**
 * Build the durable `memory/write` payload for one entry.
 * @param entry - the memory entry to wrap.
 * @returns the versioned payload for session append.
 */
export function memoryWritePayload(
  entry: import('./types.ts').MemoryEntry,
): import('./types.ts').MemoryWritePayload {
  return { version: MEMORY_WRITE_VERSION, entry }
}
