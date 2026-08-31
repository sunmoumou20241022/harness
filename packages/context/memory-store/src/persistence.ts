/**
 * Cross-session persistence for project- and global-tier memories: one JSONL
 * file per scope, append-only writes, read folds by id (last line wins)
 * mirroring the session projection's replace-by-id semantics. Session-tier
 * entries never touch disk — they are the current turn's scratch space.
 *
 * Storage layout under the resolved harness home:
 *
 * ```text
 * <home>/memory/global.jsonl
 * <home>/memory/projects/<sha256(cwd) prefix>.jsonl
 * ```
 *
 * The project file is keyed by a hash of the session's absolute cwd, not by
 * the path itself: workspace paths contain separators and characters that are
 * not safe as file names, and the harness keeps all user data under one root.
 *
 * @module @deepseek-ai/dsh-memory-store/persistence
 */

import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { dirname, join } from 'node:path'
import { MemoryId } from './brand.ts'
import { assertMemoryEntry } from './invariant.ts'
import { memoryWritePayload, MEMORY_WRITE_VERSION } from './runtime.ts'
import type { MemoryEntry, MemoryTier } from './types.ts'

/** One JSONL line's parsed JSON value; `undefined` means invalid JSON. */
type ParsedJson = unknown

/** Resolve the durable file for one workspace's project-tier memories.
 * @param baseDir - resolved harness home holding the memory directory.
 * @param cwd - absolute workspace path used to derive the project key.
 * @returns the project-tier JSONL path.
 */
export function projectMemoryFile(baseDir: string, cwd: string): string {
  const digest = createHash('sha256').update(cwd).digest('hex').slice(0, 16)
  return join(baseDir, 'memory', 'projects', `${digest}.jsonl`)
}

/** Resolve the durable file for global-tier memories.
 * @param baseDir - resolved harness home holding the memory directory.
 * @returns the global-tier JSONL path.
 */
export function globalMemoryFile(baseDir: string): string {
  return join(baseDir, 'memory', 'global.jsonl')
}

/**
 * Append one entry's payload line to a memory file, creating directories as
 * needed. Append-only keeps concurrent sessions safe without locks; a torn
 * final line is skipped by the reader.
 * @param file - the tier file resolved by {@link projectMemoryFile} or {@link globalMemoryFile}.
 * @param entry - validated entry to persist.
 */
export async function appendMemory(file: string, entry: MemoryEntry): Promise<void> {
  await mkdir(dirname(file), { recursive: true })
  await appendFile(file, `${JSON.stringify(memoryWritePayload(entry))}\n`, 'utf8')
}

/**
 * Read one tier file's entries: parse each line, keep only entries that pass
 * {@link assertMemoryEntry} and carry the expected tier, fold by id so a later
 * line replaces an earlier one (the projection's replace-by-id semantics), and
 * order by creation time. A malformed final line is tolerated; malformed
 * middle lines and non-object lines fail loud — silent skips would hide real
 * corruption behind an empty memory.
 * @param file - the tier file to read; absence yields an empty list.
 * @param tier - the single tier this file is allowed to yield.
 * @param warn - optional sink for skipped-invalid-line diagnostics.
 * @returns validated entries ordered by `createdAt`.
 */
export async function readMemories(
  file: string,
  tier: MemoryTier,
  warn?: (message: string) => void,
): Promise<MemoryEntry[]> {
  let text: string
  try {
    text = await readFile(file, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const lines = text.split('\n')
  // A torn final write leaves an empty or partial trailing line; drop it.
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop()
  const byId = new Map<string, MemoryEntry>()
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index]!
    const parsed = safeParse(line)
    if (parsed === undefined) {
      // Only the FINAL line may be torn (a crash mid-append): a broken line
      // with more lines after it is real corruption and must fail loud.
      if (index === lines.length - 1) {
        warn?.(`memory file "${file}" has a torn final line; skipped`)
        break
      }
      throw new Error(`memory file "${file}" line ${index + 1} is not valid JSON`)
    }
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error(`memory file "${file}" line ${index + 1} is not an object record`)
    }
    const record = parsed as Record<string, unknown>
    if (record.version !== MEMORY_WRITE_VERSION) {
      throw new Error(
        `memory file "${file}" line ${index + 1} uses unsupported version ${String(record.version)}; `
        + `expected ${String(MEMORY_WRITE_VERSION)}`,
      )
    }
    const entry = record.entry
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      throw new Error(`memory file "${file}" line ${index + 1} has no entry object`)
    }
    const entryRecord = entry as Record<string, unknown>
    if (entryRecord.tier !== tier) continue
    try {
      assertMemoryEntry(entryRecord as never)
    } catch {
      warn?.(`memory file "${file}" line ${index + 1} failed validation; skipped`)
      continue
    }
    byId.set(MemoryId(entryRecord.id as string), entryRecord as never)
  }
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

/**
 * Merge this session's folded entries with disk-loaded ones from previous
 * sessions: dedupe by id with the session's line winning (same id means the
 * same entry; the session copy is the live one), then order by creation time
 * so the index header and search results read chronologically.
 * @param sessionEntries - entries folded from this session's durable events.
 * @param diskEntries - entries loaded from persistence files.
 * @returns the merged, chronologically ordered list.
 */
export function mergeEntries(
  sessionEntries: readonly MemoryEntry[],
  ...diskEntries: readonly (readonly MemoryEntry[])[]
): MemoryEntry[] {
  const byId = new Map<string, MemoryEntry>()
  for (const group of diskEntries) {
    for (const entry of group) byId.set(entry.id, entry)
  }
  for (const entry of sessionEntries) byId.set(entry.id, entry)
  return [...byId.values()].sort((a, b) => a.createdAt.localeCompare(b.createdAt))
}

/** Parse one JSONL line; undefined when the line is not parseable JSON. */
function safeParse(line: string): ParsedJson {
  try {
    return JSON.parse(line) as unknown
  } catch {
    return undefined
  }
}
