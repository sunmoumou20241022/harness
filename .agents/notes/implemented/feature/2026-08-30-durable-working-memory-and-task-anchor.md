# Agent Note: Durable working memory and task anchoring

Status: implemented

English | [中文](2026-08-30-durable-working-memory-and-task-anchor.zh.md)

## Problem

Long-running sessions lose useful task state when context is compacted or a process is restarted. A prompt-only reminder cannot restore project facts, and an in-memory store cannot share decisions with later sessions. Context additions also need explicit ownership, durable reconstruction, and bounded token cost within the plugin architecture.

## Decision

The context group provides two independent plugins: `memory-store` owns durable three-tier working memory, while `task-anchor` derives a compact anti-drift reminder from the existing goal and todo event streams. Both plugins use existing agent and session extension points and are mounted by the `standard`, `code`, and `cordis` presets.

`memory-store` records each write as a versioned `memory/write` event and exposes the `memories` projection when the projection registry is composed. Session entries are cleared at `turn/start` and never reach disk. Project entries are keyed by the session cwd and global entries use one shared file; both are append-only JSONL records under the resolved DSH home. Missing files are empty, a torn final line is diagnosed and skipped, and middle-file corruption, unsupported versions, and non-object records fail loudly. Invalid entry fields are diagnosed and skipped. Search reports persistence read failures as tool errors, while index injection degrades to session-only state with a warning.

`memory_search` applies tier, category, and tag filters before ranking. It combines weighted lexical ranking with an optional dependency-free character n-gram vector ranking through reciprocal-rank fusion. The built-in embedder is local and vectors are not persisted; `embedder: none` selects lexical-only retrieval, and programmatic composition may provide a different embedder.

When enabled, `memory-store` injects a compact `[Memory Index]` user message before an accepted step if active entries exist. The index lists recent entry titles and categories and directs the model to `memory_search`; memory text is reference material that cannot override the current request or verified state. The source kind is included in the compaction protection list in the standard presets so admitted memory context is carried verbatim into a replacement checkpoint.

`task-anchor` folds `goal/change` through `dsh-goal` and folds the latest complete `todo/write` list. It injects one sourced `[Task Anchor]` user message at a configurable cadence after the downstream pre-step decision is accepted. It removes an unconsumed prior anchor before queuing a fresh one, suppresses quiet states, caps each active and pending todo group, and logs a warning rather than stopping the loop when an authoritative fold is malformed. The source kind is protected by the standard presets so an admitted anchor is retained verbatim through compaction.

Neither plugin invents a parallel task or goal event. The memory plugin owns only `memory/write` and its projection; the task-anchor plugin owns no event or projection and relies on the authoritative goal and todo streams. Model-visible messages use the existing agent/session recording path, and both source kinds remain identifiable for compaction policy and diagnostics.

## Alternatives considered

**Process-local memory only.** This would avoid file I/O and recovery rules, but it would lose project and global facts whenever the process or session changes. Durable JSONL keeps the small store inspectable and recoverable without introducing a database dependency.

**One undifferentiated memory tier.** A single scope would either leak task-local scratch state across turns or make cross-session recall impossible. Separate session, project, and global tiers make retention and sharing explicit at the write call.

**External semantic vector storage.** A remote embedding service or vector database would improve some semantic matches but add credentials, availability, latency, and deployment coupling to a small local store. The dependency-free n-gram collaborator supplies fuzzy recall without making persistence or search depend on a network service.

**Prompt-only task reminders.** A static reminder cannot reflect the current goal revision or latest todo replacement and has no durable source. Folding existing logged events keeps the anchor derived from authoritative state while avoiding a second task protocol.

**Protecting only the latest checkpoint generation.** This would allow a later compaction to replace the checkpoint that contains an original user message and lose that message's verbatim content. Summary metadata records the original protected leaf sequence, and later compactions recover it through the producing summary lineage.

## Consequences

The feature adds durable event and projection vocabulary, two model-visible source kinds, two tools, JSONL files, and per-step context additions. The memory index and task anchor consume request tokens until compaction; cadence and display caps bound additions, while compaction protection trades checkpoint compactness for verbatim retention. Search remains suitable for a small store rather than a large corpus, and append-only files do not provide locking or cross-process reconciliation.

The task-anchor cadence is process-local, but its input state is durable. Memory disk synchronization is best effort for writes so a persistence problem does not discard the current session event; search fails closed for an unreadable persisted store because an incomplete result would mislead retrieval. The strict invariant companions continue to own relationships that are actually represented in their package's event streams; task-anchor's pure render and snapshot assertions do not pretend to validate an event relationship it does not own.
