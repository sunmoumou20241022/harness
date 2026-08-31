# Agent Note: Durable working memory and task anchoring

Status: implemented

[English](2026-08-30-durable-working-memory-and-task-anchor.md) | 中文

## Problem

长时间运行的 session 会在 context 被 compaction 或进程重启后丢失有用的 task state。只有 prompt 的 reminder 无法恢复 project facts，只有内存的 store 也无法把 decisions 分享给后续 sessions。Context additions 还需要在 plugin architecture 中拥有明确 ownership、durable reconstruction 与有界 token cost。

## Decision

Context group 提供两个相互独立的插件：`memory-store` 负责 durable 的三层工作记忆，`task-anchor` 从已有 goal 与 todo event streams 派生紧凑的 anti-drift reminder。两个插件都使用现有 agent 与 session extension points，并由 `standard`、`code` 与 `cordis` presets 挂载。

`memory-store` 把每次 write 记录为版本化 `memory/write` event，并在组合 projection registry 时暴露 `memories` projection。Session entries 在 `turn/start` 时清除，永远不会写入磁盘。Project entries 按 session cwd 建立 key，global entries 使用一个共享文件；两者都以 append-only JSONL records 保存到解析后的 DSH home 下。缺失文件视为空；torn final line 会诊断并跳过；文件中间的 corruption、不支持的 version 与非 object records 会 loud failure。字段 invalid 的 entry 会诊断并跳过。Search 会把 persistence read failures 报告为 tool errors；index injection 则带 warning 降级为 session-only state。

`memory_search` 在 ranking 前应用 tier、category 与 tag filters。它通过 reciprocal-rank fusion 将加权 lexical ranking 与可选的无依赖 character n-gram vector ranking 结合。内置 embedder 在本地运行且不持久化 vectors；`embedder: none` 选择 lexical-only retrieval；TypeScript 组合可以提供其他 embedder。

启用时，如果存在 active entries，`memory-store` 会在 accepted step 前注入一条紧凑的 `[Memory Index]` user message。Index 列出 recent entry titles 与 categories，并指引模型使用 `memory_search`；memory text 是参考资料，不能覆盖当前 request 或 verified state。Standard presets 把该 source kind 放入 compaction protection list，因此已 admitted 的 memory context 会逐字携带到 replacement checkpoint 中。

`task-anchor` 使用 `dsh-goal` fold `goal/change`，并 fold 最新的完整 `todo/write` list。下游 pre-step decision accepted 后，它按可配置 cadence 注入一条 sourced `[Task Anchor]` user message。它会在入队新 anchor 前移除未消费的旧 anchor，抑制 quiet states，分别限制 active 与 pending todo groups，并在 authoritative fold malformed 时记录 warning 而不是停止 loop。Standard presets 保护该 source kind，因此已 admitted 的 anchor 会在 compaction 中逐字保留。

两个插件都不创建平行的 task 或 goal event。Memory plugin 只拥有 `memory/write` 与其 projection；task-anchor 不拥有 event 或 projection，依赖 authoritative goal 与 todo streams。模型可见 messages 使用现有 agent/session recording path，两个 source kinds 都保留可识别性，以支持 compaction policy 与 diagnostics。

## Alternatives considered

**只使用 process-local memory。** 这样可以避免文件 I/O 与 recovery rules，但 process 或 session 改变时 project 与 global facts 会丢失。Durable JSONL 让小型 store 可检查且可恢复，同时不引入 database dependency。

**一个不区分的 memory tier。** 单一 scope 要么会把 task-local scratch state 泄露到后续 turns，要么无法实现跨 session recall。Separate session、project 与 global tiers 在 write call 中明确 retention 与 sharing。

**External semantic vector storage。** Remote embedding service 或 vector database 可能改善部分 semantic matches，但会给小型 local store 增加 credentials、availability、latency 与 deployment coupling。无依赖的 n-gram collaborator 在不让 persistence 或 search 依赖 network service 的前提下提供 fuzzy recall。

**只有 prompt 的 task reminders。** Static reminder 无法反映 current goal revision 或 latest todo replacement，也没有 durable source。Fold 已记录的 events 可以让 anchor 来自 authoritative state，同时避免第二套 task protocol。

**只保护最新 checkpoint generation。** 后续 compaction 如果替换包含 original user message 的 checkpoint，就可能丢失该消息的 verbatim content。Summary metadata 记录 original protected leaf sequence，后续 compactions 通过 producing summary lineage 恢复它。

## Consequences

该功能增加 durable event 与 projection vocabulary、两个 model-visible source kinds、两个 tools、JSONL files 与每步 context additions。Memory index 与 task anchor 在 compaction 前会消耗 request tokens；cadence 与 display caps 限制 additions，而 compaction protection 以 checkpoint compactness 换取 verbatim retention。Search 适合小型 store，不适合 large corpus；append-only files 不提供 locking 或跨进程 reconciliation。

Task-anchor cadence 是 process-local，但其 input state 是 durable 的。Memory disk synchronization 对 writes 采用 best effort，因此 persistence problem 不会丢弃当前 session event；对 unreadable persisted store，search 则 fail closed，因为 incomplete result 会误导 retrieval。Strict invariant companions 继续验证 event streams 中实际存在的 relationships；task-anchor 的 pure render 与 snapshot assertions 不会假装验证它并不拥有的 event relationship。
