# Agent Note: 声明式 Task Surface 保持持久、有界且只读

Status: implemented

[English](2026-08-24-declarative-task-surface-durable-read-only.md) | 中文

## 问题

工具需要一种有界方式向浏览器消费者描述结构化 task surface，同时不能让 session log 依赖某个 UI 实现。临时 renderer 会在回放和重连时消失；把完整且可变的 UI 状态放进 projection 又会复制 durable 数据，并使 projection 变成 authority。内容由 assistant 控制，因此 unrestricted Markdown、原始 HTML、嵌入媒体和自动链接行为也会给 tool result 带来不必要的渲染攻击面。

runtime 还需要识别当前活动的 surface。后续 tool result 不能静默替换已有 surface；即使没有 UI 专用 dismissal transport，普通用户消息也必须能够绕过 surface。

## 决策

`@deepseek-ai/dsh-task-surface` 负责面向浏览器的、有版本的 Task Surface 模型和 parser。parser 拒绝未知键、不支持的版本、重复标识符、无效表格行、非 HTTP(S) Markdown 目标、未声明的字段值以及超出字节和条目限制的值。成功规范化会 detach 并递归冻结模型和值。默认规范化限制为每个模型 64 KiB、64 个 block、32 个 field、200 行表格和每次提交 32 KiB；消费者可以在 parser 边界选择更小限制。

tool result 在 `tool/result.data.meta` 的 `kind: 'dsh/task-surface'`、`version: 1` 下携带完整规范化 presentation model。`task-surface` session projection 只保存活动实例的 `callId` 和 branded `surfaceId`，因此重连和读取消费者可以识别当前 surface，而不会把模型复制进派生状态。projection 在首个有效 Task Surface result 上打开；无关事件保持原状态；普通 `user/message` 关闭它；匹配的 `task-surface/dismissed` 事件也关闭它。

普通 projection 采用容错语义：malformed metadata 和不匹配的 dismissal data 保持旧状态不变。package-owned `./invariant` companion 执行严格 replay fold，拒绝第二个活动实例的打开以及指向其他 surface 的 dismissal。这样可选 read view 与 authoritative event stream 的 fail-closed 校验彼此分离。注册由 fiber 所有，因此卸载插件会移除 projection unit。

Task Surface Markdown 被视为不可信 assistant 内容。renderer 必须省略原始 HTML 和嵌入媒体，将远程图片仅渲染为 alt 文本，关闭自动链接预览，并要求用户显式激活绝对 `http:` 和 `https:` 链接。本包提供策略和 URL 检查；renderer 仍负责执行策略。

初始发布为只读版本；完整 bundle 注册与 web 渲染器已在[渲染器笔记](2026-08-26-task-surface-web-renderer.zh.md)中交付，其卡片把格式化确认文本作为一条普通排队用户消息提交。dismissal transport、ApiProxy 方法、工具实现与 Dock 集成仍由后续消费者负责。本包提供 presentation 与 correlation seam，不创建 task、不调度 agent，也不提供 multi-agent control plane。

## 备选方案

**只把 surface 放在临时 UI service 中。** 这样可以避免 durable metadata，但会在 replay、reconnect 和进程重启后丢失 surface。因此 tool result 是 durable authority，而 projection 只派生活动 identity。

**把完整模型复制进 session projection。** 这样读取消费者会更方便，但会复制 event payload、扩大派生状态，并产生两个可能不一致的位置。因此 projection 只保存 `callId` 和 `surfaceId`。

**让容错 projection 同时承担 validator。** 对可选 read view 来说静默丢弃 malformed 或不匹配事件是合适的，但这会隐藏 durable stream 的损坏。严格生命周期检查保留在 package-owned invariant companion 中。

**允许任意 Markdown 和浏览器 HTML 行为。** 这会让 renderer 承担更大的 assistant-content 攻击面，也会允许 task-surface contract 不需要的链接和媒体行为。固定策略让渲染范围保持有意的狭窄。

**在本 package 中一并交付 submission、transport 和 Dock 集成。** 这会在消费者 contract 尚未形成前把声明式模型绑定到具体消费者，并把 presentation seam 变成 orchestration surface。这些消费者之后可以自行增加 durable event 和生命周期决策。

## 后果

回放或重连的 session 可以从 durable tool metadata 识别唯一活动 surface，而无需在 projection 中重建 UI 状态。严格 replay 具有单活动实例不变量；普通用户输入仍是通用 bypass，消费者也可以增加显式 dismissal event。

本 package 增加 `dsh/task-surface` presentation metadata 词汇、`task-surface/dismissed` event 词汇和 `task-surface` projection key。需要 fail-closed 生命周期校验的部署，除了 root plugin 还必须加载 `@deepseek-ai/dsh-task-surface/invariant`。未执行 `TASK_SURFACE_MARKDOWN_POLICY` 的 renderer 不属于本 package 的安全保证范围。

模型仍看到 tool-result 内容，而不是隐藏 prompt 文本：本 package 不注入 instruction、不生成独立 model context，也不改变 host 已选择暴露的 durable result 之外的 token 或 KV-cache 输入。未来的 mutable submission 或 transport 行为必须显式扩展 event contract，而不能把这个只读 package 改造成 control plane。

持久化和 identity authority 有意分散在[事件溯源 session](2026-06-11-event-sourced-sessions.md)、[带身份的不可变消息](2026-07-28-identified-immutable-message-values.md)、[可重建 request](2026-07-05-reconstructable-requests.md)以及[claimed inbox lifecycle](2026-07-31-claimed-pre-step-inbox-lifecycle.md)中。
