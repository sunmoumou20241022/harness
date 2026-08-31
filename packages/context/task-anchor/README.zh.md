# @deepseek-ai/dsh-task-anchor

[English](README.md) | 中文

在 step boundary 提供 anti-drift context producer。它 fold authoritative `goal/change` 与 `todo/write` event streams，并按周期注入一条紧凑的 `[Task Anchor]` user message，其中包含当前 objective 与未完成工作。旧的未消费 anchor 会被替换，因此重复 step 不会累积 stale copies。`standard`、`code` 与 `cordis` agent preset 都会挂载此包。

## 组合

```yaml
- id: task-anchor
  name: '@deepseek-ai/dsh-task-anchor'
  config:
    injectEverySteps: 1
    maxTodoLines: 6
    reminder: true
```

插件注册一个 `agent/pre-step` listener，要求普通 agent composition 提供 `agents`、`goal`、`llm` 与 `session` capabilities。它拥有 `task-anchor` message source，但不拥有 session event 或 projection。host 的 invariant registry 如果要求此包的 companion，可以加载 `./invariant`；该 installer 注册包的 ownership 并验证 pure anchor helpers，而 durable goal 与 todo relationships 仍由各自 source packages 负责。

`injectEverySteps` 至少为 1，控制每个 agent 的 process-local cadence。`maxTodoLines` 分别限制 active 与 pending items 的可见行数，每个 group 都可能附加 overflow marker。`reminder` 控制末尾要求模型在行动前检查 objective 的 instruction。默认每个 accepted model step 注入一次，每个 group 显示六行，并包含 reminder。

## Folded task state

goal 由 `dsh-goal` 的 `foldGoal` fold，因此 revision、phase、blocked reason 与 round counters 遵循 goal package 的 durable semantics。Todos 是 whole-list replacements：最新的 well-formed `todo/write` payload 获胜。Malformed goal 或 todo payload 不会被静默解释为空状态；pre-step listener 会记录 warning，并只跳过该次 anchor injection。

没有 current goal 且没有 unfinished todo 时 anchor 保持 quiet；新的 active goal 尚未开始 round 且没有 open todo 时保持 quiet；completed goal 没有 unfinished work 时也保持 quiet。Active、paused 或 blocked goal 会渲染 objective 与 round count。即使 goal 完成或被清除，open todos 仍会显示。Active todos 位于 `Now`；pending todos 位于 `Next`；completed items 只计入 summary counts，不再作为行重复。

## Injection semantics

Listener 会先 delegate 到下游 pre-step chain。Rejected decision 或 aborted signal 不会注入。对于 cadence 到期且 accepted 的 step，它会从 next-step inbox 移除 pending `task-anchor` messages，并 prepend 一条新的 sourced `UserMessage`。如果 snapshot 不值得 anchor，pending stale anchors 仍会被移除，但不会添加 replacement。

Step counter 在进程内按 `Agent` 保存，不是 durable progress counter。Goal 与 todo facts 是 durable 的，因此新进程可以从 session replay 重建下一个 anchor，但 cadence 会从该内存 agent instance 重新开始。

## Public vocabulary

root module 导出 `TaskAnchorConfig`、`TaskAnchorSnapshot`、`TaskAnchorSource`、`deriveAnchorSnapshot`、`foldTodos`、`renderAnchorText`、`TASK_ANCHOR_HEADER`、`TASK_ANCHOR_DEFAULTS`、`assertTaskAnchorSnapshot` 与 `assertAnchorText`。`./types` outlet 包含 `task-anchor` message-source declaration 与 pure types。本包不会为 injected message 追加 event；现有 agent inbox 与 session recording path 负责模型可见 user messages 的重建。

## 模型体验

### Objective 与 todo reminder

#### 模型看到的内容

在注入的 step 中，模型会看到类似下面的 sourced user message。Paused 与 blocked goals 会带 phase suffix；blocked goals 还包含记录的 reason。Renderer 分别限制 `Now` 与 `Next` groups，并将省略项标为 `(+N more)`。这条消息是由 durable state 生成的 reminder，不会替换当前 user request 或 goal/todo tools。

##### Rendered anchor

```markdown
[Task Anchor]
Objective: Build the login flow (round 3/50)
Todos: 1 done, 1 active, 2 pending
Now:
  - Fix token refresh
Next:
  - Add e2e tests
  - Update docs
Before acting, confirm the step serves the objective or a pending item above; if not, re-read the objective.
```

#### Token 影响

每个到期的 accepted step 增加一条 model-visible user message。旧的 pending anchor 会在 replacement 入队前移除，但已 admitted 的 anchor 会一直留在 history 中，直到被 compaction shadow。增大 `injectEverySteps` 可以减少 additions，但会降低 objective refresh 频率。Line cap 限制 todo detail；active goal 存在时 objective 与 status counters 仍会保留。

#### KV Cache 影响

在 downstream preparation 接受 step 后，anchor 会 prepend 到 next-step inbox。它成为该 request 新增的 context，不会改写前面的 durable prefix。替换未消费的 anchor 可以避免 stale duplicate reminders 扩展 request；已 admitted 的 anchor 在 compaction 前仍会改变后续 prefix。

## 已知限制与延后工作

- **Process-local cadence**——injection counter 按内存中的 agent 保存，不会从 resumed session 恢复；只有 folded goal 与 todo state 是 durable 的。
- **Reminder 而非 enforcement**——消息会提示 objective alignment，但不能强制模型选择哪个 tool 或 action；goal 与 todo packages 负责各自的状态转换。
- **一份 current todo list**——`todo/write` 按 complete replacement 解释，本包不会合并独立 todo writers，也不会在 anchor 中保存 completed history。
- **有界 presentation**——过长的 objective 或 todo text 会被 anchor invariant 拒绝，每个 status group 按配置的 line cap 截断，而不是做 semantic summary。
- **无 event companion**——task-anchor 没有 package-owned event relationship 可以 fold；goal 与 todo streams 的严格 durable validation 仍由 `dsh-goal` 与 `dsh-todo` companions 负责。
- **Malformed state 采用 fail-soft**——authoritative fold malformed 时记录 warning 并跳过该 step 的 context addition，因此 anti-drift support 不会停止 agent loop。
