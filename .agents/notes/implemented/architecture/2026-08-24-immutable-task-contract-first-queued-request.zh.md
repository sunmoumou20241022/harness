# Agent Note: 不可变 task contract 锚定首条排队请求

Status: implemented

[English](2026-08-24-immutable-task-contract-first-queued-request.md) | 中文

## 问题

runtime 已经有一个带身份且不可变的 `UserMessage`，但 session 还没有一个 durable identity 来表示启动该 session 工作的 task。若从当前 prompt、第一条 admitted `user/message` 或进程内 agent 状态推导 task identity，它会在请求被拒绝、取消、compact 或 resume 时变化。并且不能让 live inbox notification 通过 listener 顺序选出胜者：另一个 listener 可能在 task-contract listener 执行前同步排入较晚消息。

这里缺少的边界刻意小于 multi-agent scheduler。single-principal runtime 只需要一个稳定的 correlation value，使它能跨越 inbox、session、request reconstruction 与外部 task consumer，而不复制请求文本，也不引入第二个消息身份。

## 决策

`@deepseek-ai/dsh-task-contract` 记录进入一个 session 的 durable `agent/inbox/spliced` stream 中最早的直接用户请求。已有的不可变 `MessageId` 继续作为请求身份。一个 `task/contract` 事件保存生成的 `TaskContractId`、该 `MessageId` 与紧邻之前的 inbox-splice 序号。contract 只追加一次且是 log-only：删除、claim、pre-step rejection、cancellation 与之后是否 admitted 都不会重写它。

capture listener 会扫描 session 的 event history，寻找最早的合格 user-source message：按 event sequence 选择最早的 inbox splice，并在该 splice 中按 message array order 解决多个合格 message 的顺序。它不信任 notification 到达顺序，也不直接使用当前 callback 收到的 message。因此 reentrant insertion 仍是确定的：选择由 durable event stream，而非 Cordis listener registration order 决定。插件在已有 agent 上 hot load 时也会扫描 session 当前的 event history，从而在缺少 contract 时补齐。

当 `sessionProjections` seam 可用时，root package 会注册容错的 `task-contract` session projection，供可选 read consumer 使用。单独发布的 `./invariant` companion 负责 strict replay fold：校验精确 payload、只接受一个 contract、要求存在 predecessor splice 与 user-source message，并拒绝指向任何较晚直接请求的 contract。需要 fail-closed validation 的组合加载该 companion；projection 不被视为会静默修复损坏 durable stream 的 authority。

这个 package 只负责 identity 与 correlation。它不创建 agent、不委派工作、不路由能力、不调度 rounds，也不定义 multi-agent control plane。它是 single-principal runtime 的第一步，而不是 orchestration protocol。

## 备选方案

**绑定第一条 admitted `user/message`。** 这会让 task identity 跟随一次成功的 model-visible turn，但 rejection 与 cancellation 会抹掉 session 的原始 task，延迟或 resume 的工作也需要第二条 durable discovery 规则。本契约不采用该语义；若未来需要 admitted-request identity，应作为独立决策加入。

**直接使用 live `agent/inbox/inserted` callback 的 message 与 sequence。** 这很短，也保留了现有 notification shape，但同步 reentrancy 允许另一个 listener 在 callback 执行前排入较晚请求。选择必须由 durable log，而非 observer order 所有，因此 callback 只触发 prefix scan。

**把 task identity 保存在进程内 agent state。** 这避免新增事件，却会在 persistence、resume、fork 与外部 consumer 间丢失 identity，并使 task 依赖恰好挂载的 runtime instance。session log 才是 authority。

**在这里构造 multi-agent task graph 或 capability router。** 这会在 single-principal 边界稳定之前把 task identity 与 coordination、ownership、scheduling 混在一起。它们属于未来独立契约；本 package 刻意不提供 control plane。

**让 projection 充当 validator 并静默忽略 malformed event。** 容错 read view 对可选 consumer 有用，但吞掉 durable authority 的损坏会隐藏 corruption。严格关系检查保留在 package-owned invariant companion 中。

## 后果

第一条直接请求可以在进入 model step 之前关联，其 identity 在 inbox removal、rejection、cancellation、replay 与 process restart 后仍保留。消费者可以将 task 连接到精确的不可变 request message 与其 inbox admission，而无需匹配 content。

durable format 新增 `task/contract`，并在组合提供 session-projection seam 时新增 `task-contract` projection key。加载 root package 且提供该 seam 的部署得到 best-effort read view；需要 fail-closed 的部署必须同时加载 `@deepseek-ai/dsh-task-contract/invariant`。未来若要从 queued-request 语义改为 admitted-request 语义，不得静默改变该事件；必须建立新 contract 或显式做 format 决策。

该选择保留一个 principal，并把 scheduling、delegation、skills 与 capability routing 留在已有 seam。相关 authority 有意分散在[事件溯源 session](2026-06-11-event-sourced-sessions.md)、[可重建 request](2026-07-05-reconstructable-requests.md)、[统一消息 delivery](2026-07-22-unified-send-and-coalesced-user-messages.md)、[context injection](2026-07-24-separate-context-injection-from-turn-execution.md)、[带身份的不可变消息](2026-07-28-identified-immutable-message-values.md)与[claimed inbox lifecycle](2026-07-31-claimed-pre-step-inbox-lifecycle.md)中。
