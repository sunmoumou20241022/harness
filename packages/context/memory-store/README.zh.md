# @deepseek-ai/dsh-memory-store

[English](README.md) | 中文

为 agent session 提供 session、project、global 三层工作记忆。`memory_write` 写入其中一层；`memory_search` 使用词法排序和可选的本地字符 n-gram 相似度检索；可选的 step-boundary 消息暴露 active entries 的紧凑索引。`standard`、`code` 与 `cordis` agent preset 都会挂载此包。

## 组合

```yaml
- id: memory-store
  name: '@deepseek-ai/dsh-memory-store'
  config:
    injectIndex: true
    maxSearchResults: 10
    persist: true
    embedder: ngram
```

插件要求提供 `tools` registry。它注册 `memory_write` 与 `memory_search` 工具；当组合提供 `sessionProjections` seam 时，还注册 `memories` projection。`injectIndex` 控制 step-boundary context producer；`persist` 控制 project 与 global entries 的磁盘读写。YAML loader 使用 `embedder: ngram` 选择内置 n-gram embedder；用 TypeScript 组合时可以传入 `MemoryStoreServices.embedder`，接入合适的外部 embedder。

## Memory tiers

session entry 是当前 turn 的 scratch context，在 `turn/start` 时从 fold 后的 projection 中移除，永远不会写入磁盘。project entry 供使用同一个 workspace cwd 的 session 共享。global entry 供所有 workspace 共享。project 与 global entries 以 JSONL record 追加到解析后的 DSH home 下，并由后续 session 加载。

project 文件名使用 `sha256(cwd)` 的前 16 个十六进制字符。路径不会暴露 workspace path，所有 memory data 都位于 harness home 下。文件或 session projection fold 时，后写入的同一 memory id record 会替换先前的 record。

## Durable vocabulary

每次写入都会追加一个包含 `MemoryEntry` 的版本化 `memory/write` event。该 event 是 log-only，`memories` projection 按 id fold entries。首次写入前 projection 为 null；`turn/start` 只保留 project 与 global entries。`MemoryEntry` 包含 branded id、tier、category、title、content、tags、creation timestamp，以及可用时记录创建它的 session id。

root module 导出 public entry 与 tier types、`MemoryId`、`MemoryWritePayload`、`MemoryStoreSource`、`applyMemoriesProjection`、persistence helpers、retrieval helpers，以及 `MemoryEmbedder` 与 `ScoredEntry` interfaces。`./types` outlet 包含 declaration vocabulary；`./invariant` 导出 entry assertion 与 companion plugin。

## Persistence behavior

`memory_write` 先追加 durable session event，因此即使磁盘同步失败，当前 session 仍保留该 entry。project 或 global 磁盘失败会包含在 tool result 中，而不会被静默报告为成功。没有 session cwd 的 project write 仍对当前 session 可见，但会报告未持久化。

`memory_search` 读取当前 session projection；对于非 session 查询，还读取适用的 global 与 project files。缺失文件表示空 store。由于中断追加可能留下 torn final JSONL line，reader 会跳过它并写入诊断；文件中间的 invalid JSON、不支持的 payload version 或非 object record 会 loud failure。字段 validation 失败的 entry record 会被报告并跳过。读取持久化 store 失败时，search 会报告 tool error，而不是返回看似完整的空结果。持久化数据不可读时，index injection 会降级为 session-only entries 并记录 warning。

## Retrieval

tier、exact category 与 tag filters 会在 ranking 前应用。非空 query 会对剩余 entries 排序，而不是要求 substring match。Lexical ranking 对 title、tag、category 与 content terms 使用加权，并支持 CJK bigrams 与 Latin/digit tokens。默认的本地 n-gram embedder 增加 character-level vector ranking；reciprocal-rank fusion 合并 lexical 与 vector 的顺序，不要求校准两种 score。`embedder: none` 选择 lexical-only retrieval。空 query 按 chronological order 浏览最新 entries。

## 模型体验

### Memory context

#### 模型看到的内容

模型会看到两类 sourced user message。step-boundary index 以 `[Memory Index]` 开头，为每个非空 tier 列出 count 与最近的 title/category pairs，并指引模型使用 `memory_search` 获取完整内容。Search 与 write results 是由各自 tool presentation methods 渲染的普通 tool results。Memory text 是参考资料：可能已经过时，永远不能覆盖当前 user request 或已验证的当前状态。

启用 `injectIndex` 时，index 会在 accepted model step 前刷新。没有 active entries 时不会注入；准备下一个 index 时，未消费的旧 index message 会被替换。每个 tier 最多显示 20 个 recent entries；这个 display cap 不限制 search results。

#### Token 影响

启用 active memories 时，每个 accepted step 都会增加一条紧凑的 user message；在 compaction shadow 它之前，该消息会留在 visible session history 中。`memory_write` 与 `memory_search` tool calls 也会消耗 model request 的正常 tool-call 与 tool-result tokens。磁盘持久化与 vector calculation 不增加 model tokens。Compaction presets 可以保护 `memory-store` source kind，使 index 或 memory-related context message 原样携带到 replacement checkpoint 中。

#### KV Cache 影响

Index injection 在 step boundary 采用 append-only 方式，因此已有 request prefix 仍可复用，只需计算新增 context。替换未消费的 next-step index 可以避免重复 pending context 累积。Compaction protection 会将选定内容保留在 checkpoint message 中；它保存信息，但会使这些内容成为 replacement prefix 的一部分，从而影响下一个 request 的 cache prefix。

## 已知限制与延后工作

- **小型本地 store**——启用 n-gram vector path 时，会按需为每个 candidate 做 embedding；vectors 不持久化，本包不提供远程 vector database。
- **启发式相关性**——lexical 与 n-gram ranking 支持语言特征，但不是 semantic model retrieval；调用方应检查返回内容，并使用当前 tools 获取当前事实。
- **Append-only files**——JSONL records 在读取时 fold，没有 compaction、garbage collection、locking protocol 或超出 append behavior 的跨进程冲突解决。
- **Workspace identity**——project scope 遵循 session cwd 的精确字符串；同一 workspace 的不同 spelling 或 mount 会产生不同 project files。
- **不自动写入**——本包提供 memory tools，但不会决定哪些 facts 值得持久化，也不会删除过时 entries。
- **有界 index**——注入的 header 只概括 recent entries，不包含完整 content；模型需要调用 `memory_search` 获取细节。
