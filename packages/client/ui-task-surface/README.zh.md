# @deepseek-ai/dsh-client-ui-task-surface

[English](README.md) | 中文

Task Surface 渲染插件（浏览器半端）：占用 `tool.call.toolview` 槽位的 `dsh/task-surface` 键位。分发由元数据驱动而非工具名驱动——只要已落定调用的持久结果 `meta` 携带 `kind: 'dsh/task-surface'`，`ui-tool` 就会把该调用路由到本包，产出表面的工具无需对应的客户端改动。卡片用领域解析器（`decodeTaskSurfacePresentationMeta`）对每次调用的展示元数据解码一次，渲染冻结的规范化模型：stack 或 2/3 列 grid 的 section，承载 markdown/metrics/table/diff/notice 五种块，其后是声明的字段编辑器。元数据畸形或缺失时降级为本地化的不可用行，不丢弃调用；模型从不重取或重推导，回放保持稳定。Markdown 按领域的不可信内容策略渲染（远程图片仅 alt、省略原始 HTML），在本渲染点强制执行。领域解析器经平台种子表解析，bundle 与 web 内核共享同一实例。

字段是仅草稿的 UI 状态，以每个字段声明的初始值播种（toggle 默认 false）。必填文本为空时禁用提交；提交先规范化草稿（`normalizeTaskSurfaceValues`），经 `formatTaskSurfaceSubmission` 渲染为文本，再通过注入的按会话动词（`session.prompt`）把格式化文本作为一条普通排队用户消息发出。接受后卡片切换到已提交态并移除编辑器；提交被拒则内联展示失败原因并回到可编辑态。会话绑定缺失折叠进拒绝分支。关闭传输与产出表面的工具仍属消费方后续工作（见已实现的架构笔记）。

`/client` 导出插件主体（`apply`/`inject`）与 `TaskSurfaceCard` 组件及其属性和注入动词类型。

## Model Experience

仅通过提交的消息体现：格式化的确认文本作为排队用户回合进入会话，与手输消息完全一致，产出的 agent 在下一步回答它。渲染卡片、编辑字段、提交被拒都不产生模型可见内容。

#### KV Cache effect

接受的提交向历史尾部追加一条用户消息，与其他排队提示一样扩展缓存；未提交的编辑没有缓存效应。

## Known Limitations and Deferred Work

- **暂无宿主侧生产者** —— 尚无内置工具产出 `dsh/task-surface` 元数据；在消费方工具落地前，fixture 回合与测试手工构造样本。
- **无关闭通道** —— 模型侧 `TaskSurfaceDismissalId` 路径没有客户端入口；表面在会话生命周期内保持可操作。
