# @deepseek-ai/dsh-task-surface

[English](README.md) | 中文

面向浏览器的声明式 Task Surface 模型与会话投影。宿主侧工具可以在 `tool/result.meta` 中保留有界模型；客户端规范化模型，按显式 Markdown 策略渲染，并通过 session-projection 缝读取当前活动实例。

## 组合

```yaml
- id: task-surface
  name: '@deepseek-ai/dsh-task-surface'
```

当 `sessionProjections` 存在时，插件注册 `task-surface` 投影键。投影只保存 `{ callId, surfaceId }`；回放元数据保存规范化模型。后续普通 `user/message` 会关闭活动实例，匹配的 `task-surface/dismissed` 事件也会关闭它。

## 模型与限制

第一版模型包含标题、非空 section、有界内容块、可选字段和提交标签。解析器拒绝未知键、不支持的版本、重复标识符、无效表格行、非 HTTP(S) Markdown 目标以及不符合字段声明的值。规范化后的模型和值会递归冻结。

默认限制为每个规范化模型 64 KiB、64 个 block、32 个 field、200 行表格和每次规范化提交 32 KiB。调用方可以在解析边界传入更小的限制。

## 安全策略

Task Surface Markdown 是不可信的 assistant 内容。渲染器必须省略原始 HTML 和嵌入媒体，将远程图片转为仅显示 alt 文本，关闭自动链接预览，并要求用户显式激活绝对 `http:` 与 `https:` 链接。其他 scheme 会被拒绝。

## 模型体验

### Task Surface 展示

#### 模型看到什么

模型看到工具声明的输入以及工具实现选择的规范化 `tool/result`。本包不会注入提示词，也不会添加隐藏的模型上下文。

#### Token 影响

规范化模型保存在 tool-result 元数据中，并计入序列化的会话事件。本包不会额外生成提示词文本。

#### KV Cache 影响

本包没有独立的 KV-cache 影响；影响来自工具结果以及宿主随后组装的模型请求。

## 已知局限与延后工作

- **第一阶段只读**——本包不接收提交、不协调关闭请求、不认领队列条目，也不调度 agent。
- **宿主集成部分延后**——ApiProxy 方法、工具实现、活动读取服务与 Dock 集成由后续消费者负责；完整 web bundle 注册与 Web 工具视图卡片（[dsh-client-ui-task-surface](../../client/ui-task-surface/README.zh.md)）已交付。
- **渲染器负责执行策略**——解析器提供 Markdown 策略和 URL 校验器；Web Markdown 渲染器必须在渲染 block 时应用该策略。
- **只允许一个活动实例**——在当前实例被绕过或关闭前，严格回放拒绝第二个打开实例；会话日志仍是权威来源。
