# Agent Note: Task Surface 从结果元数据持久渲染

Status: implemented

[English](2026-08-26-task-surface-web-renderer.md) | 中文

## Problem

[Task Surface 包](2026-08-24-declarative-task-surface-durable-read-only.zh.md)交付了持久的展示词汇表，却没有渲染器：携带 `dsh/task-surface` 元数据的 web 会话只能回退到通用工具行，而且没有任何机制指明应由哪个客户端包来绘制一个产出工具名称任意的调用结果。渲染器还需要领域解析器，而客户端插件不得在平台基线之外对其他包做值导入，若在渲染器里打包私有解析器副本，校验策略就会分叉。

## Decision

`@deepseek-ai/dsh-client-ui-task-surface` 在 `tool.call.toolview` 槽位注册一个 `dsh/task-surface` 键位。`ui-tool` 按结果元数据分发，而非按调用名分发：只要已落定调用的 `tool/result.data.meta` 携带 `kind: 'dsh/task-surface'`，无论产出工具叫什么名字都会路由到键控卡片；不带该元数据的调用保持既有的通用回退。因此产出工具无需保留名，也无需对应的客户端改动。

卡片只读取已落定调用的持久 meta。它用 `decodeTaskSurfacePresentationMeta` 解码一次，渲染冻结的规范化模型，解码失败时显示本地化的不可用行。它从不读取实时会话状态，所以回放与重连渲染出相同内容。

提交复用领域规范化器与格式化器，把格式化文本作为一条普通排队用户消息经注入的按会话动词发出。没有引入新的事件词汇：提交的确认内容与手输消息完全一致地进入日志，模型可见内容仍可从会话日志重建。字段草稿保持为临时 UI 状态，从不入日志。注册由 fiber 持有；销毁 fiber 即移除键位与词典。

渲染器经平台种子表导入 `@deepseek-ai/dsh-task-surface/client`，而非外部声明，使 bundle 与内核宿主投影解析到同一个解析器实例。这沿用了既有模式：静态链接的客户端包同时把导入词写进种子表，slots 与 primitives 客户端即是如此。

## Alternatives considered

**按保留调用名分发。** 产出工具将耦合到命名约定，通用回退也无法再区分"未知工具"与"表面工具"；元数据键不需要产出方协调，且在工具改名后仍然有效。

**在渲染器内打包私有的解析器副本。** 两个解析器实例可能在策略更新后分叉，并在每个动态 bundle 里复制代码。种子表保持唯一权威实例。

**把卡片放进 `ui-tool`。** 把声明式展示折叠进通用行渲染器会让表面渲染器无法独立加载或卸载，也让从不出示表面的消费者白白增大 `ui-tool`。

**把字段草稿或已提交状态写入会话。** 持久权威是工具结果与提交的用户消息；持久化草稿会把临时 UI 状态复制进派生数据，且对回放毫无收益。

## Consequences

web bundle 新增 `task-surface` 宿主投影行与 `ui-task-surface` 渲染行，平台种子表新增一项；不加载 web 应用的组合不受影响。浏览器卡片把格式化确认文本作为一条普通排队用户消息提交；关闭传输、API 代理方法、产出表面的工具与 Dock 集成仍属消费方后续工作。在这些工具落地前，fixture 回合与测试手工构造样本元数据。
