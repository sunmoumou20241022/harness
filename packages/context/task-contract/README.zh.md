# @deepseek-ai/dsh-task-contract

[English](README.md) | 中文

`一个 session 中最早排入队列的直接用户请求`的不可变身份。这个包保留请求已有的 `MessageId` 与紧邻其之前的 `agent/inbox/spliced` 序号；当组合提供 session-projection seam 时，包会暴露该值的读视图。

## 组合

```yaml
- id: task-contract
  name: '@deepseek-ai/dsh-task-contract'
```

包要求提供 `agents`；当组合中提供 `sessionProjections` 时，会注册可选的读 projection。它由 base bundle 默认加载。`./client` 与 `./types` 出口只包含不可变词汇；host runtime 使用根入口。

## 契约

用户来源消息进入任一 inbox target 后即成为 task 候选。按 durable session 序号最早出现的合格消息获胜，即使另一个 inbox listener 发生重入、在本包的 live notification 运行前又排入了较晚消息。包追加一次 `task/contract` 事件，其中包含生成的 `TaskContractId`、请求已有的 `MessageId` 以及前置 splice 序号。删除、拒绝、claim 或之后是否成功 admitted 都不会重写该 contract：它标识 session 中最早排队的直接请求，而不是一次成功的 model turn。

当组合提供 session-projection seam 时，包会注册供可选消费者使用的容错读视图。单独发布的 `./invariant` companion 会严格 fold 完整事件流，并拒绝 malformed payload、重复 contract、缺少前置 splice、非 user 引用，以及指向非最早直接用户 inbox admission 的 contract。

## 模型体验

### Task identity

#### 模型看到的内容

`task/contract` 事件不会注入 prompt。模型可见的请求内容仍是不可变的 `UserMessage` 与其他 context producer 产生的消息。

#### Token 影响

log-only contract 事件不增加模型 token。

#### KV Cache 影响

contract 不改变请求内容或 cache reuse。

## 已知限制与延后工作

- **一个 session，一个 principal**——本包不创建 agent、不委派工作、不路由能力，也不实现 multi-agent control plane。
- **排队而非 admitted**——contract 有意保留 pre-step rejection 或 cancellation 之前的首条直接请求；未来若需要 admitted-request identity，应建立独立契约。
- **Diagnostics companion**——严格的关系拒绝由 `./invariant` 提供；需要 fail-closed durable validation 的组合必须加载该 companion。
