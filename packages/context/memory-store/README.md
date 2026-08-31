# @deepseek-ai/dsh-memory-store

English | [中文](README.zh.md)

Three-tier working memory for agent sessions. `memory_write` records session, project, or global entries; `memory_search` retrieves them with lexical ranking and optional local character n-gram similarity; an optional step-boundary message exposes a compact index of active entries. The package is mounted by the `standard`, `code`, and `cordis` agent presets.

## Composition

```yaml
- id: memory-store
  name: '@deepseek-ai/dsh-memory-store'
  config:
    injectIndex: true
    maxSearchResults: 10
    persist: true
    embedder: ngram
```

The plugin requires the `tools` registry. It registers the `memory_write` and `memory_search` tools and, when the `sessionProjections` seam is available, the `memories` projection. `injectIndex` adds the step-boundary context producer; `persist` controls disk reads and writes for project and global entries. The YAML loader uses the built-in n-gram embedder selected by `embedder: ngram`; programmatic composition can pass a `MemoryStoreServices.embedder` when an external embedder is appropriate.

## Memory tiers

A session entry is scratch context for the current turn and is removed from the folded projection at `turn/start`. It is never written to disk. A project entry is shared by sessions using the same workspace cwd. A global entry is shared across workspaces. Project and global entries are appended as JSONL records under the resolved DSH home and are loaded by later sessions.

The project file uses the first 16 hexadecimal characters of `sha256(cwd)` as its filename. The path does not expose the workspace path and keeps all memory data below the harness home. A later record with the same memory id replaces the earlier record when the file or session projection is folded.

## Durable vocabulary

Each write appends a versioned `memory/write` event containing a `MemoryEntry`. The event is log-only and the `memories` projection folds entries by id. The projection is null before the first write, and `turn/start` retains only project and global entries. `MemoryEntry` carries a branded id, tier, category, title, content, tags, creation timestamp, and the creating session id when available.

The root module exports the public entry and tier types, `MemoryId`, `MemoryWritePayload`, `MemoryStoreSource`, `applyMemoriesProjection`, persistence helpers, retrieval helpers, and the `MemoryEmbedder` and `ScoredEntry` interfaces. The `./types` outlet contains the declaration vocabulary; `./invariant` exports the entry assertion and companion plugin.

## Persistence behavior

`memory_write` first appends the durable session event, so the current session retains the entry even when disk synchronization fails. Project and global disk failures are included in the tool result rather than silently reported as success. A project write without a session cwd remains session-visible but reports that it was not persisted.

`memory_search` reads the current session projection and, for non-session queries, the applicable global and project files. A missing file is an empty store. A torn final JSONL line is skipped with a diagnostic because it can result from an interrupted append; invalid JSON in the middle of a file, an unsupported payload version, or a non-object record fails loudly. An entry record that fails field validation is reported and skipped. Search reports persisted-store read failures as tool errors instead of returning an apparently complete empty result. Index injection degrades to session-only entries and logs a warning when persisted data cannot be read.

## Retrieval

Filters for tier, exact category, and tag are applied before ranking. A non-empty query ranks the remaining entries rather than requiring a substring match. Lexical ranking uses weighted title, tag, category, and content terms, with CJK bigrams and Latin/digit tokens. The default local n-gram embedder adds character-level vector ranking; reciprocal-rank fusion combines the lexical and vector orderings without requiring score calibration. `embedder: none` selects lexical-only retrieval. An empty query browses the newest entries in chronological order.

## Model Experience

### Memory context

#### What the model sees

The model sees two kinds of sourced user message. The step-boundary index begins with `[Memory Index]`, lists the count and recent title/category pairs for each non-empty tier, and directs the model to `memory_search` for full content. Search and write results are ordinary tool results rendered by their tool presentation methods. Memory text is reference material: it may be stale and never overrides the current user request or verified current state. The index is refreshed before an accepted model step when `injectIndex` is enabled, omitted when there are no active entries, and replaced when an unconsumed earlier index message is still queued. It shows at most 20 recent entries per tier; this display cap does not cap search results.

#### Token effect

The index adds a compact user message for each accepted step with active memories, and the message remains in the visible session history until compaction shadows it. `memory_write` and `memory_search` tool calls also consume the normal tool-call and tool-result tokens for the model request. Disk persistence and vector calculation add no model tokens. Compaction presets can protect the `memory-store` source kind so an index or memory-related context message is carried verbatim into a replacement checkpoint.

#### KV Cache effect

Index injection is append-only at the step boundary, so an existing request prefix remains reusable and only the newly added context is computed. Replacing an unconsumed next-step index before admission avoids accumulating duplicate pending context. Compaction protection keeps selected content in the checkpoint message; it preserves information but makes that content part of the replacement prefix and therefore affects the next request's cache prefix.

## Known Limitations and Deferred Work

- **Small local store** — retrieval embeds every candidate on demand when the n-gram vector path is enabled; vectors are not persisted and this package does not provide a remote vector database.
- **Heuristic relevance** — lexical and n-gram ranking is language-aware but is not semantic model retrieval; callers should inspect returned content and use current tools for current facts.
- **Append-only files** — JSONL records are folded at read time and there is no compaction, garbage collection, locking protocol, or cross-process conflict resolution beyond append behavior.
- **Workspace identity** — project scope follows the exact session cwd string; different spellings or mounts of one workspace produce different project files.
- **No automatic writing** — the package exposes memory tools but does not decide which facts deserve durable storage or delete stale entries.
- **Bounded index only** — the injected header summarizes recent entries and does not include full content; the model must call `memory_search` for details.
