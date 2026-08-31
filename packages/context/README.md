# context/ — request-context extensions

English | [中文](README.zh.md)

Product plugins that add model-visible request context or durable request/task identity without defining a tool. `agent-instructions` and `task-contract` are included by the default `dsh-agent-spine-demo` bundle and can be disabled through bundle config; `time-context`, `tmux-context`, `session-reference`, `file-reference`, and `file-reference-local` are opt-in.

| Package | Role | ctx key |
|---|---|---|
| [`session-reference/`](session-reference/README.md) | Bounded snapshots of other sessions | `ctx.sessionReferenceResolver` |
| [`file-reference/`](file-reference/README.md) | File-reference discovery seam and `@file` grammar | `ctx.fileReferences` |
| [`file-reference-local/`](file-reference-local/README.md) | Local-filesystem file-reference provider | — |
| [`time-context/`](time-context/README.md) | Current-time and elapsed-time context | — |
| [`tmux-context/`](tmux-context/README.md) | tmux location context | — |
| [`agent-instructions/`](agent-instructions/README.md) | Workspace-instruction context | — |
| [`task-contract/`](task-contract/README.md) | Immutable first-direct-request task identity | — |
| [`memory-store/`](memory-store/README.md) | Three-tier working memory, persistence, and hybrid search | — |
| [`task-anchor/`](task-anchor/README.md) | Folded goal and todo context at step boundaries | — |

Session references are documented in [docs/subsystems/session-reference.md](../../docs/subsystems/session-reference.md); the [`agent-instructions` decision record](../../.agents/notes/implemented/feature/2026-06-24-workspace-context.md) owns its per-agent/session isolation and lifecycle split.
