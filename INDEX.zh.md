# DeepSeek Harness 仓库索引（包地图 · 配置地图 · 命令速查）

> 用途：**改任何东西之前先查这张表**，不用再做全局搜索。
> 整理于 2026-08-30，覆盖 236 个包。新增/移动包后请同步本表（包描述取自各 package.json）。
> 带星标 ★ 的是我们项目组自己加的包。配套阅读：桌面 `dsh123/` 中文架构资料（01~11）。

## 本次工作记忆功能

| 部分 | 位置 | 说明 |
|---|---|---|
| 三层工作记忆 | `packages/context/memory-store/` | `memory_write`、`memory_search`、session/project/global 持久化、索引注入与 focused tests |
| 任务锚 | `packages/context/task-anchor/` | 从 goal/todo event streams 派生 `[Task Anchor]`，在 step boundary 注入并限制展示量 |
| 压缩保留 | `packages/compaction/compaction/`、`packages/compaction/compaction-basic/` | 保留 memory 与 task-anchor source kinds，并沿 summary lineage 传递保护信息 |
| 组合入口 | `apps/cli/config/agent-presets/{standard,code,cordis}/`、`packages/bundle/{base,web-app}/` | 默认组合、bundle 依赖与 web-app 覆盖配置 |
| 设计与限制 | `.agents/notes/implemented/feature/2026-08-30-durable-working-memory-and-task-anchor.md` | 实现决策、取舍、持久化与 compaction 行为的唯一说明入口 |

## 本次工作树中保留的参考示例

| 示例 | 位置 | 说明 |
|---|---|---|
| SearXNG + Docker | `examples/docker-search-mcp/` | 通过 MCP 接入本地 SearXNG 的 opt-in 配置、初始化脚本与中英文说明；不属于默认组合 |
| MiniSearch MCP | `examples/minisearch-mcp/` | 面向本地 MiniSearch 服务的轻量 stdio MCP adapter、self-test、配置与中英文说明；`node_modules/` 已清理，需要时在该目录重新 `npm install` |

## 一、先记住五个入口

| 入口 | 位置 | 说明 |
|---|---|---|
| dsh CLI | `apps/cli`（bin 名 `dsh`） | 一切命令的入口；`dsh web` 起浏览器面 |
| Web 前端 | `apps/web`（vite 构建） | dist 由 CLI 的 webserver 服务 |
| 桌面壳 | `apps/desktop` | Minke 壳 + 双击启动的 `.command` 脚本 |
| 插件组合 | `apps/cli/config/agent-presets/<profile>/` | minimal / standard / code / cordis 四套预设 |
| 全部脚本 | 根 `package.json` | pnpm 命令（见第四节） |

## 二、按任务找位置（最常用速查表）

### 界面 / 前端（packages/client/）

| 想改什么 | 去哪里 |
|---|---|
| 聊天消息流、气泡、复制/分支按钮 | `packages/client/ui-conversation/src/client/chat/`（ChatView、AssistantNodeView、AssistantMarkdown） |
| 思考中(Think)行的显示/让位 | 同上 `ReasoningRow.tsx`、`ReasoningRow.module.css` |
| 运行中活动状态（原 Deep diving → 步骤流） | 同上 `TurnActivity.tsx`、`turn-activity.ts`、`TurnActivity.module.css` |
| 输入框、Enter 发送、上下键历史 | `packages/client/ui-conversation/src/client/skeleton/InputBar.tsx` + `input/` |
| conversation 域界面文案（中/英） | `packages/client/ui-conversation/src/client/locales.ts` |
| 其余界面文案、语言切换 | `packages/client/locale`（zh/en 字典）+ 各 ui-* 包自己的 locales |
| 工具调用卡片（bash/read/搜索…） | `packages/client/ui-tool` |
| 侧栏会话树、搜索、分组 | `packages/client/ui-sidebar` |
| 设置页各分区 | `packages/client/ui-settings*`（general / models / plugins） |
| 主题、颜色 token | `packages/client/ui-theme` |
| @文件 / @会话 / @子代理 引用 | `packages/client/ui-reference`、`ui-subagent` |
| GoalBar（目标条） | `packages/client/ui-goal` |
| 计划模式开关 | `packages/client/ui-plan` |
| 提问弹层（ask_user_question） | `packages/client/ui-user-questions` |
| 前端热更新（dev） | `packages/client/hmr`；命令 `pnpm dev:web` |
| 前端引导/登录页 | `packages/client/ui-settings-general`（onboarding） |

### Agent 核心（packages/core/）

| 想改什么 | 去哪里 |
|---|---|
| 系统提示词组装 | `packages/core/system-prompt` |
| 工具注册、执行管线、守卫、并发 | `packages/core/tools`；流程图 `docs/tool-execution-pipeline.md` |
| Agent 循环（一步怎么走） | `packages/core/agent-loop` |
| Agent 接口/注册表/事件词表 | `packages/core/agent` |
| 会话事件源（Event Log） | `packages/core/session` |
| 默认模型选择 | `packages/core/agent-default-model` |

### 模型（packages/llm/）

| 想改什么 | 去哪里 |
|---|---|
| 统一消息/流协议、BlockAssembler | `packages/llm/llm`（types.ts、stream.ts） |
| DeepSeek 适配器 | `packages/llm/llm-deepseek`（验证孪生 `llm-pi-ai`） |
| 请求重试策略 | `packages/llm/llm-retry` |
| token 计量 | `packages/llm/token-meter` |
| 测试用假模型（回放/故障） | `packages/test-support/llm-replay`、`llm-mock-server` |

### 记忆与上下文（packages/context/）

| 想改什么 | 去哪里 |
|---|---|
| 三层记忆系统（session/project/global）★ | `packages/context/memory-store`（memory_write / memory_search 工具 + 索引头注入） |
| 任务锚（每步重注入目标+todo）★ | `packages/context/task-anchor` |
| AGENTS.md/CLAUDE.md 注入 | `packages/context/agent-instructions` |
| 时间上下文 | `packages/context/time-context`；tmux 位置 `tmux-context` |
| 上下文压缩 | `packages/compaction/`（compaction-basic 摘要、tool-result-pruner 裁剪、command-compact /命令） |
| 首条请求任务契约 | `packages/context/task-contract` |

### 工具集（模型能调用的）

| 想改什么 | 去哪里 |
|---|---|
| 文件 read/write/edit | `packages/fs/tool-fs`、`tool-str-replace-editor` |
| glob/grep 搜索 | `packages/fs/tool-fs-search`（内置 ripgrep） |
| bash / pwsh | `packages/shell/tool-bash`、`tool-pwsh`（持久版 *-persistent） |
| web_search / web_fetch | `packages/web/tool-web` + 提供者 `web-search-deepseek/exa/perplexity`、`web-fetch-http` |
| MCP 外部工具接入 | `packages/mcp/mcp-client`；配置写在 cordis.yml 的 mcp 行 |
| 子代理委派 | `packages/subagent/tool-subagent`（控制 `*-control`、汇报 `*-report`） |
| todo | `packages/todo/tool-todo` |
| Goal 工具 | `packages/goal/tool-goal`（命令 `command-goal`，轮次 `goal-round-driver`） |
| ask_user_question | `packages/interaction/tool-ask-user` |
| 会话历史查询工具 | `packages/session-query/tool-session-query` |
| 技能加载 | `packages/skill/tool-skill`（提供者 `skill-filesystem`、`skill-badge`） |
| 工作流 | `packages/workflow/tool-workflow`（Ralph 循环 `tool-ralph`） |
| 后台任务 | `packages/jobs/tool-jobs`（job_output/list/kill） |
| 常驻终端六工具 | `packages/terminal/tool-terminal` |
| LSP 跳转工具 | `packages/lsp/tool-lsp` |

### 安全与权限

| 想改什么 | 去哪里 |
|---|---|
| 沙箱接缝与各平台实现 | `packages/sandbox/`（bwrap/landlock/Seatbelt/Windows ACL） |
| 每调用沙箱策略解析 | `packages/sandbox/sandbox-policy` |
| 文件写入围栏 | `packages/fs/fs-sandbox`；读写观察策略 `fs-observation-policy` |
| 审批（一次性人机确认） | `packages/interaction/user-approval` |
| 权限预设（产品级选择） | `packages/interaction/permission-presets` |

### 持久化与会话数据

| 想改什么 | 去哪里 |
|---|---|
| JSONL 落盘 | `packages/session/session-persistence-jsonl` |
| SQLite 落盘 | `packages/session/session-persistence-sqlite` |
| 投影（memories/todos/plan…） | `packages/session/session-projection`（缓存 `*-cache`） |
| 会话标题 | `packages/session/session-title*` |
| 会话搜索（FTS5）/导出 | `packages/session-query/session-query-sqlite`、`session-log-export` |
| 存储枢纽 KV | `packages/storage/`；附件 `attachment/`；超大结果 `spill/` |

### 启动 / 组合 / 桌面

| 想改什么 | 去哪里 |
|---|---|
| dsh 子命令行为 | `apps/cli/src/`（bin.ts 起步） |
| 预设内容（哪些插件进哪个 profile） | `apps/cli/config/agent-presets/<名>/agent.cordis.yml` |
| 组合 bundle 层 | `packages/bundle/base|web-app|headless` |
| 桌面双击启动 `.command` | `apps/desktop`（打包脚本 scripts/） |
| 外部链接用 Chrome 打开 | `apps/desktop` 壳层（open-external 处理） |
| Web 服务端口/静态服务 | `packages/host/webserver`、`frontend-static` |
| 启动环境变量解析 | `packages/boot/app-boot`、`packages/util/launch-environment` |

### 测试与验证

| 想改什么 | 去哪里 |
|---|---|
| 各包单测 | 每包 `tests/` 目录（pnpm test 全跑） |
| Web e2e 场景 | `apps/web/tests/*.e2e.ts` |
| e2e golden 基准 | `apps/web/tests/snapshots/<套件名>/`（session.jsonl + *.expected.md） |
| 刷新 golden | `pnpm test:web:refresh`（DSH_SNAPSHOT=refresh） |
| 快照测试 | `pnpm test:snapshot` / `:record` / `:refresh` |
| jsdom 组件测试 | 各 ui 包 `tests/*.client.spec.tsx` + `packages/test-support/client-runtime` |

## 三、配置文件地图

| 文件 | 管什么 |
|---|---|
| `package.json`（根） | 全部 pnpm 脚本（见第四节） |
| `pnpm-workspace.yaml` | 工作区包发现 |
| `tsconfig.base.json` / `tsconfig.host.json` | Host 聚合类型检查（后端 + 测试） |
| `tsconfig.base.client.json` / `tsconfig.client.json` | Client 聚合类型检查（浏览器面） |
| `vitest.*.config.ts` | 单测 / e2e / 快照 / web / 压力 各套 |
| `tsdown.config.ts` | 库打包（host/client 双面） |
| `apps/cli/config/agent-presets/*/*.yml` | 四套预设的插件清单与配置 |
| `apps/web/`（vite） | 前端构建 |
| `knip.json`、`.oxlintrc*.json`、`.jscpd.json`、`lefthook.yml` | 死代码 / lint / 重复度 / git 钩子 |
| `AGENTS.md`（根，CLAUDE.md 是它的软链） | 仓库贡献规范；文档规范在 `docs/AGENTS.md`（.md + .zh.md + .i18n.yaml 三件套） |
| `$DSH_HOME/`（用户机） | settings.yaml、.env 凭据、sessions/ 会话日志、附件 |
| cordis.yml（任意组合处） | 插件启用与配置；MCP server 也写在这里（mcp-client 消费） |

## 四、命令速查（真机在仓库根执行）

| 目的 | 命令 |
|---|---|
| 全量构建 | `pnpm build`（官方档 `pnpm build:official`） |
| 只建库 | `pnpm build:lib`（host 面 + client 面） |
| 建前端 | `pnpm build:web` |
| 类型检查 | `pnpm typecheck` |
| Lint / 修复 | `pnpm lint` / `pnpm lint:fix` |
| 全部单测 | `pnpm test` |
| e2e | `pnpm test:e2e` |
| 快照 | `pnpm test:snapshot`（记录 `:record`，刷新 `:refresh`） |
| Web e2e + 刷 golden | `pnpm test:web:refresh` |
| 起 dsh | `pnpm dsh …`（即 `node --import tsx/esm apps/cli/src/bin.ts`） |
| 前端开发热更 | `pnpm dev:web` |
| 桌面 | `pnpm desktop:start` / `build` / `package` / `typecheck` |
| 全部门槛 | `pnpm check:all`；卫生档 `pnpm hygiene` |
| 发布 | `pnpm release:dsh` / `pack` / `verify` 等 |

注意：在没有 pnpm 的沙盒 VM 里，用 `node_modules/.bin/vitest run <文件>` 逐包跑测试、
`node_modules/.bin/tsc -b tsconfig.host.json` 做类型检查即可。

## 五、234 个包分域清单

描述为各包 package.json 原文（英文）。目录列可整段粘贴给搜索用。

### packages/acp/ — ACP 自动化协议服务器（JSON-RPC 驱动本 Harness 的 Agent）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/acp/acp` | `dsh-acp` | Automation-only Agent Client Protocol server for driving DeepSeek Harness agents over JSON-RPC stdio |

### packages/api/ — 远程 BFF 装配与 Typert RPC 网关

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/api/gateway` | `dsh-api-gateway` | Typert Remote Host dispatcher and Client API endpoint |
| `packages/api/remotes` | `dsh-api-remotes` | Remote BFF assembly and Host Agent/Session lookup policy |

### packages/attachment/ — 附件（图片等）不可变存储

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/attachment/attachment` | `dsh-attachment` | Durable immutable attachment storage seam for the DeepSeek Harness |
| `packages/attachment/attachment-local` | `dsh-attachment-local` | Private content-addressed DSH_HOME attachment storage |

### packages/boot/ — 各 app 可执行文件的启动胶水（.env、Loader 引导）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/boot/app-boot` | `dsh-app-boot` | Shared boot glue for the app bins: .env loading, fail-loud Loader guards, snapshot-aware config resolution, and the Loader boot sequence |
| `packages/boot/cmdline` | `dsh-cmdline` | Immutable command-line handoff from a dsh launcher to any app plugin that injects cmdlineArgs |

### packages/bundle/ — 可安装组合层：base=核心、web-app=浏览器面、headless=一次性跑

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/bundle/base` | `dsh-base` | The shared dsh core as a profile bundle: every profile's first patch layer, inserting the base plugin rows over the empty profile root |
| `packages/bundle/headless` | `dsh-headless` | The dsh one-shot bundle: a direct core Agent/Session runner over dsh-base with no Host, HTTP, or browser layer |
| `packages/bundle/web-app` | `dsh-web-app` | The dsh browser-surface bundle: the web patch layer over dsh-base plus the runtime glue plugin (frontend dist serving, web-surface prompt, bash runtime variables, URL line) |

### packages/client/ — 浏览器 UI（每个 ui-* 包是一个界面域，双面打包 host/client）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/client/connection` | `dsh-client-connection` | Wire consumer layer: HTTP-up/WebSocket-down client, ConnectionController dual streams with reconnect, and fixture api |
| `packages/client/hmr` | `dsh-client-hmr` | Dev-only hot-reload driver for script-loaded client entries: SSE rebuilt frames → invalidate/prefetch → fiber swap through the vendored Loader entry |
| `packages/client/locale` | `dsh-client-locale` | Locale plugin: Host-backed zh/en preference, browser-derived fallback, locale snapshots, and typed namespace dictionaries |
| `packages/client/modules` | `dsh-client-modules` | Client module system, dual-face: node half composes the __DSH_BOOT__ entry graph (incremental dsh.client scan, bundle route, index tap, webPlugins service); browser half is the lazy-CJS module table the vendored cordis Loader consumes as its internal seam |
| `packages/client/runtime` | `dsh-client-runtime` | Client core services: SlotRegistry, SessionRuntime (scope tree + object layer) |
| `packages/client/ui-agent-preset` | `dsh-client-ui-agent-preset` | Agent-preset surfaces: the default for later sessions, this session's seat, and the composition editor |
| `packages/client/ui-attachment` | `dsh-client-ui-attachment` | Dynamic attachment presentation plugin for conversation input and message-image slots |
| `packages/client/ui-brand-official` | `dsh-client-ui-brand-official` | Official DeepSeek Harness brand occupants for the Web client's sidebar and conversation Hero slots |
| `packages/client/ui-commands` | `dsh-client-ui-commands` | Client command surface: global directory cache, '/' source, three command UI kinds, popupSelect registry |
| `packages/client/ui-conversation` | `dsh-client-ui-conversation` | Conversation domain: skeleton, ordered chat flow, composer with the Host-backed busy-Enter preference, and details host |
| `packages/client/ui-deliverables` | `dsh-client-ui-deliverables` | Produced-files turn tail and clickable final-response file references for Web |
| `packages/client/ui-directory-picker-browse` | `dsh-client-ui-directory-picker-browse` | In-app directory browsing surface: the workspace directory-flow owner rendering the host's listing and creation primitives |
| `packages/client/ui-directory-picker-native` | `dsh-client-ui-directory-picker-native` | Native directory-picker surface: the renderless workspace directory-flow occupant driving the host's OS chooser |
| `packages/client/ui-goal` | `dsh-client-ui-goal` | Session goal surface: GoalBar docked above the composer, read from the goal session projection |
| `packages/client/ui-input-trigger` | `dsh-client-ui-input-trigger` | Input trigger pipeline: '/' and '@' detection, candidate menu, pick routing to registered sources |
| `packages/client/ui-jobs` | `dsh-client-ui-jobs` | Session-header background-job list: live registry state mirrored from session/jobs frames |
| `packages/client/ui-layout` | `dsh-client-ui-layout` | Shell plugin: three-column AppFrame with drag handles, ctx.layout viewing-state service (navigation + panels) |
| `packages/client/ui-message-feedback` | `dsh-client-ui-message-feedback` | Per-message feedback controls contributed to the assistant-message action strip, backed by the messageFeedback Host Remote |
| `packages/client/ui-model-selection` | `dsh-client-ui-model-selection` | Model selection: the /model popupSelect over session.models / session.selectModel |
| `packages/client/ui-permission-presets` | `dsh-client-ui-permission-presets` | Permission surfaces: a new-session default in General settings and a current-session /permission popup over the permissions projection |
| `packages/client/ui-plan` | `dsh-client-ui-plan` | Plan-mode composer control: the conversation.input.plan seat over the plan projection and the /plan command channel |
| `packages/client/ui-primitives` | `dsh-client-ui-primitives` | Pure React atoms for the dsh web UI: controls, icons, markdown, and JSON inspectors (zero cordis) |
| `packages/client/ui-reference` | `dsh-client-ui-reference` | Unified Web @file and @session reference source |
| `packages/client/ui-renderer` | `dsh-client-ui-renderer` | Browser UI renderer: React slot bindings, ctx.uiRenderer, and the assembled application root |
| `packages/client/ui-settings` | `dsh-client-ui-settings` | Settings domain base plugin: the settings-namespace scope service and the canonical settings slot-type contract |
| `packages/client/ui-settings-general` | `dsh-client-ui-settings-general` | Settings ownerless-copy and product onboarding plugin: the General section, shell trigger/header chrome content, settings dictionaries, and the versioned welcome notice |
| `packages/client/ui-settings-models` | `dsh-client-ui-settings-models` | Models settings and shared product-onboarding dialogs over existing settings and credential joins |
| `packages/client/ui-settings-plugin-inventory` | `dsh-client-ui-settings-plugin-inventory` | Read-only Cordis Loader inventory tab in Web Plugins settings |
| `packages/client/ui-settings-plugins` | `dsh-client-ui-settings-plugins` | Plugins settings section with feature-owned tabs and configurable host-plane plugin cards |
| `packages/client/ui-sidebar` | `dsh-client-ui-sidebar` | Sidebar plugin: session multi-level tree, search, grouping, state dots |
| `packages/client/ui-skill` | `dsh-client-ui-skill` | Web skill references and the dedicated skill tool row |
| `packages/client/ui-slots` | `dsh-client-ui-slots` | Slot registry pure core: SlotMap declaration merging, single register composition API, four-share props types, store-seat types, renderer install seam |
| `packages/client/ui-subagent` | `dsh-client-ui-subagent` | Subagent conversation catalog, continuation routing UI, and '@' reference source |
| `packages/client/ui-task-surface` | `dsh-client-ui-task-surface` | Client Task Surface renderer: the keyed transcript card over durable tool-result presentation metadata, with declarative field controls and an ordinary-prompt submit action |
| `packages/client/ui-theme` | `dsh-client-ui-theme` | Theme plugin: Host bootstrap for the pre-plugin palette; DOM-free ThemeRuntime for light/dark/system state; --dsw-* token styles and Appearance settings row |
| `packages/client/ui-tool` | `dsh-client-ui-tool` | Client Tool call-tree renderer and keyed per-tool presentation slot |
| `packages/client/ui-trajectory` | `dsh-client-ui-trajectory` | Trajectory event ledger with an interactive timing overview: pure-consumer plugin registering into the conversation ViewMap (no service) |
| `packages/client/ui-user-questions` | `dsh-client-ui-user-questions` | Web ask_user_question feature: host tool mount plus composer-takeover question UI |
| `packages/client/ui-workflow-run` | `dsh-client-ui-workflow-run` | Durable workflow-run Conversation Node and nested member disclosure for dsh web |
| `packages/client/ui-workspace` | `dsh-client-ui-workspace` | Workspace picker plugin: one WorkspacePicker registered into the sidebar and empty-state workspace slots |
| `packages/client/web` | `dsh-client-web` | Web boot kernel: static module table, Cordis loader, framework-free boot page, and UI-renderer handoff |

### packages/code-runtime/ — run_code 代码执行接缝（Python 子进程 / worker 线程）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/code-runtime/code-runtime` | `dsh-code-runtime` | Abstract code-execution seam (ctx.codeRuntime) for the DeepSeek Harness |
| `packages/code-runtime/code-runtime-python` | `dsh-code-runtime-python` | CPython subprocess implementation of the DeepSeek Harness code-execution seam |
| `packages/code-runtime/code-runtime-worker-thread` | `dsh-code-runtime-worker-thread` | Worker-thread implementation of the DeepSeek Harness code-execution seam |

### packages/compaction/ — 上下文压缩（token 驱动摘要 + 工具结果裁剪）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/compaction/command-compact` | `dsh-command-compact` | Human-facing slash command for explicit session compaction |
| `packages/compaction/compaction` | `dsh-compaction` | Abstract compaction service seam (ctx.compaction) for the DeepSeek Harness |
| `packages/compaction/compaction-basic` | `dsh-compaction-basic` | Token-meter-driven compaction policy and LLM summarization backend for the DeepSeek Harness |
| `packages/compaction/compaction-tool-result-pruner` | `dsh-compaction-tool-result-pruner` | Replay-safe model-free head/middle/tail pruning for tool-result surface nodes |

### packages/context/ — 每步注入的上下文插件（记忆、任务锚、指令文件、时间…）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/context/agent-instructions` | `dsh-agent-instructions` | Workspace context loader for AGENTS.md/CLAUDE.md instruction files |
| `packages/context/file-reference` | `dsh-file-reference` | File-reference discovery contract and shared @file grammar |
| `packages/context/file-reference-local` | `dsh-file-reference-local` | Local-filesystem ctx.fileReferences provider with bounded fuzzy indexes |
| `packages/context/memory-store` | `dsh-memory-store` ★ | Three-tier memory store with index headers, search, and step-boundary context injection |
| `packages/context/session-reference` | `dsh-session-reference` | Cross-session snapshot references and durable untrusted model context (ctx.sessionReferenceResolver) |
| `packages/context/task-anchor` | `dsh-task-anchor` ★ | Step-boundary task anchor: re-injects the current goal and todo progress before every model step so long tasks stay on objective |
| `packages/context/task-contract` | `dsh-task-contract` | Immutable first-user-request contract for one DeepSeek Harness session |
| `packages/context/time-context` | `dsh-time-context` | Opt-in durable per-step context with the current time and elapsed time |
| `packages/context/tmux-context` | `dsh-tmux-context` | Opt-in durable per-step context with this agent's tmux pane and window location |

### packages/core/ — 核心脊柱：session 事件源、system-prompt、tools 管线、agent/agent-loop

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/core/agent` | `dsh-agent` | Agent interface, registry, initiator scope, and event vocabulary for the DeepSeek Harness |
| `packages/core/agent-default-model` | `dsh-agent-default-model` | Default model selection shared by Agent entry points |
| `packages/core/agent-loop` | `dsh-agent-loop` | The concrete agent loop plugin for the DeepSeek Harness |
| `packages/core/agent-tool-presentation` | `dsh-agent-tool-presentation` | Agent-plane presentation selector: composes one agent's tools as Code Mode, native, or both |
| `packages/core/scope` | `dsh-scope` | Scoped-context registration primitive (scope tags, scope-filtered event dispatch) for the DeepSeek Harness |
| `packages/core/session` | `dsh-session` | Event-sourced session store for the DeepSeek Harness |
| `packages/core/system-prompt` | `dsh-system-prompt` | System prompt assembly registry for the DeepSeek Harness |
| `packages/core/tools` | `dsh-tools` | Tool registry and execution pipeline for the DeepSeek Harness |

### packages/credentials/ — 凭据引用（settings 存引用，$DSH_HOME/.env 存值）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/credentials/credentials` | `dsh-credentials` | Abstract credential seam (ctx.credentials): settings carry references to secrets, providers own the values |
| `packages/credentials/credentials-local` | `dsh-credentials-local` | File-backed credentials provider ($DSH_HOME/.env under the live process environment) for the DeepSeek Harness |

### packages/e2b/ — E2B 云沙箱适配

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/e2b/e2b` | `dsh-e2b` | Shared E2B sandbox lifecycle for DeepSeek Harness provider adapters |
| `packages/e2b/fs-e2b` | `dsh-fs-e2b` | E2B filesystem implementation for DeepSeek Harness |
| `packages/e2b/subprocess-e2b` | `dsh-subprocess-e2b` | E2B subprocess implementation for DeepSeek Harness |

### packages/examples/ — 可运行示例 bundle

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/examples/acp-demo` | `dsh-acp-demo` | ACP automation server app: agent spine + JSONL persistence + ACP transport, with a JSON-RPC stdio bin |
| `packages/examples/agent-spine-demo` | `dsh-agent-spine-demo` | The default executor-less/UI-less agent spine with fallback session titles, provider-routed retry, and optional persisted goals |
| `packages/examples/jsonrpc-demo` | `dsh-sdk-jsonrpc-demo` | Bin that boots an external Cordis config for the stdio JSON-RPC SDK runtime |

### packages/experimental/ — 实验区（Agent Teams 等，不进正式发布）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/experimental/agent-team` | `dsh-experimental-agent-team` | Implicit-root Agent Teams roster, durable peer mailbox, and shared task DAG |
| `packages/experimental/tool-agent-team` | `dsh-experimental-tool-agent-team` | Scoped model-facing Agent Teams tools over ctx.agentTeams |

### packages/extensions/ — 自修改/动态双面插件（模型写的插件即时挂载）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/extensions/cordis-client-runner` | `dsh-cordis-client-runner` | Browser half of dynamic dual-half plugin packages: event subscription, closure evaluation, guard facade, and loader entries |
| `packages/extensions/cordis-host-runner` | `dsh-cordis-host-runner` | Dynamic package definition registry, host-half sandbox lifecycle, and invoke handler table for model-mounted dual-half packages |
| `packages/extensions/tool-cordis` | `dsh-tool-cordis` | Self-referential cordis toolset: inspect the live runtime, mount and dispose model-written plugins |
| `packages/extensions/ui-cordis` | `dsh-client-ui-cordis` | Cordis dynamic-plugin definition card: the keyed cordis_define tool row with its run/stop switch |

### packages/feedback/ — 会话/消息反馈

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/feedback/command-feedback` | `dsh-command-feedback` | Log-only session feedback producer and human-facing slash command |
| `packages/feedback/message-feedback` | `dsh-message-feedback` | Lifecycle-bound per-message rating and note sidecar for the DeepSeek Harness |

### packages/fs/ — 文件系统接缝 + read/write/edit/glob/grep 工具 + 沙箱文件策略

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/fs/fs` | `dsh-fs` | Abstract filesystem capability seam (ctx.fs) for the DeepSeek Harness — vocabulary types, the FileSystem service (text IO + optional version-guarded atomic mutations), and the fs/* policy event vocabulary |
| `packages/fs/fs-local` | `dsh-fs-local` | Local-filesystem implementation of the DeepSeek Harness filesystem seam (ctx.fs) |
| `packages/fs/fs-observation-policy` | `dsh-fs-observation-policy` | File-context policy plugin for the DeepSeek Harness — observed-state, read-before-edit, and version-guarded write/edit added over the ctx.fs provider seam through the fs/* event gate (no service API) |
| `packages/fs/fs-sandbox` | `dsh-fs-sandbox` | Sandbox-enforcing implementation of the DeepSeek Harness filesystem seam: fences write/edit by the per-call sandbox mode (read-only denies mutation, workspace-write contains it to the workspace + temp roots) while reads pass through |
| `packages/fs/tool-fs` | `dsh-tool-fs` | Model-facing filesystem tools (read, write, edit) over the DeepSeek Harness filesystem seam (ctx.fs) |
| `packages/fs/tool-fs-search` | `dsh-tool-fs-search` | Model-facing filesystem discovery tools (glob, grep) backed by the packaged ripgrep binary (@vscode/ripgrep) |
| `packages/fs/tool-str-replace-editor` | `dsh-tool-str-replace-editor` | Model-facing view, create, literal replace, and line insert tool over the Harness filesystem service |

### packages/goal/ — 同会话目标状态 + /goal 命令 + 轮次驱动

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/goal/command-goal` | `dsh-command-goal` | Human-facing slash command for persisted same-session goals |
| `packages/goal/goal` | `dsh-goal` | Event-sourced same-session goal state and lifecycle service for the DeepSeek Harness |
| `packages/goal/goal-round-driver` | `dsh-goal-round-driver` | Race-fenced same-session goal-round driver |
| `packages/goal/tool-goal` | `dsh-tool-goal` | Model-facing same-session goal tools with execution-time authority checks |

### packages/guard/ — 防循环提醒 + 工具超时策略

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/guard/repeat-tool-reminder` | `dsh-repeat-tool-reminder` | Repeat-tool-call guard plugin: advisory reminders when an agent loops on identical tool calls |
| `packages/guard/timeout-policy` | `dsh-tool-call-timeout-policy` | Tool-call timeout policy: a tools/execute wrapper that arms a per-tool deadline on exec.signal and returns TOOL_TIMEOUT when it wins |

### packages/hooks/ — Claude Code / Codex 钩子协议桥

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/hooks/hook-protocol` | `dsh-hook-protocol` | Shared Claude Code / Codex hook wire protocol: matcher engine, stdin/exit-code/stdout codec, multi-hook merge, and hook/* session events |
| `packages/hooks/hooks-claude-code` | `dsh-hooks-claude-code` | Bridge plugin: run a Claude Code hooks.json / settings hook config on the DeepSeek Harness interception seams |
| `packages/hooks/hooks-codex` | `dsh-hooks-codex` | Bridge plugin: run a Codex hooks.json hook config on the DeepSeek Harness interception seams |

### packages/host/ — Web 宿主侧服务（HTTP 路由、静态前端、目录选择器、插件清单）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/host/apiproxy` | `dsh-host-apiproxy` | API gateway: the ApiProxy contract (api/), the fetch carrier pair (fetch/), and the host-side gateway plugin providing ctx.apiProxy |
| `packages/host/directory-picker` | `dsh-host-directory-picker` | Abstract workspace-directory picking seam (ctx.directoryPicker) for the DeepSeek Harness web GUI host |
| `packages/host/directory-picker-auto` | `dsh-host-directory-picker-auto` | Adaptive chooser of the directory-picker seam: resolves the host situation at boot and mounts the native or browse backend for the DeepSeek Harness web GUI host |
| `packages/host/directory-picker-browse` | `dsh-host-directory-picker-browse` | In-app browsing backend of the directory-picker seam (listing/creation primitives over the host filesystem) |
| `packages/host/directory-picker-native` | `dsh-host-directory-picker-native` | Native-OS-chooser backend of the directory-picker seam for the DeepSeek Harness web GUI host |
| `packages/host/frontend-static` | `dsh-host-frontend-static` | SPA dist server for the Web shell: owns the webserver fallback seat, serving the built frontend with index-tap injection, traversal rejection, and SPA index fallback |
| `packages/host/plugin-inventory` | `dsh-host-plugin-inventory` | Read-only Remote projection of current Cordis Loader plugin state |
| `packages/host/webserver` | `dsh-host-webserver` | Web route-registration plugin: HTTP and upgrade routes, index transform taps, and static dist fallback; knows no harness concepts |

### packages/identity/ — 匿名用户标识

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/identity/anonymous-user-id` | `dsh-anonymous-user-id` | Shared anonymous user identity for DeepSeek Harness telemetry and feedback correlation |

### packages/interaction/ — 审批、ask_user_question、人面命令注册、权限预设

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/interaction/commands` | `dsh-commands` | Plugin-owned human command registry for DeepSeek Harness UIs |
| `packages/interaction/permission-presets` | `dsh-permission-presets` | User-facing permission presets (ctx.permissionPresets) for the DeepSeek Harness: one product-level Permissions select bundling the sandbox-mode and approval-policy knobs, written through to their own session events |
| `packages/interaction/tool-ask-user` | `dsh-tool-ask-user` | Model-facing ask_user_question tool over the ctx.userQuestions seam |
| `packages/interaction/user-approval` | `dsh-user-approval` | User-approval seam (ctx.approval) for the DeepSeek Harness: one-shot permission decisions dispatched to composed answerers over the approval/request waterfall, fail-closed by default |
| `packages/interaction/user-questions` | `dsh-user-questions` | Abstract user-questions seam (ctx.userQuestions) for asking the human during agent runs |

### packages/jobs/ — 后台任务注册表 + job_* 工具

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/jobs/jobs` | `dsh-jobs` | Background job registry (ctx.jobs) for the DeepSeek Harness — shared ids, owner isolation, polling, cancellation, and completion listeners for long-running tool work |
| `packages/jobs/jobs-local` | `dsh-jobs-local` | Process-local implementation of the DeepSeek Harness background job registry seam |
| `packages/jobs/tool-jobs` | `dsh-tool-jobs` | Model-facing background job control tools (job_output, job_list, job_kill) over the ctx.jobs registry |

### packages/llm/ — 模型接入：统一协议、DeepSeek 适配器、重试、token 计量

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/llm/llm` | `dsh-llm` | Provider-neutral LLM service interface for the DeepSeek Harness |
| `packages/llm/llm-deepseek` | `dsh-llm-deepseek` | DeepSeek chat-completions adapter for the DeepSeek Harness LLM seam |
| `packages/llm/llm-pi-ai` | `dsh-llm-pi-ai` | pi-ai-backed DeepSeek adapter for the DeepSeek Harness LLM seam (design-verification twin of dsh-llm-deepseek) |
| `packages/llm/llm-retry` | `dsh-llm-retry` | Provider-routed LLM request retry policy for the DeepSeek Harness |
| `packages/llm/token-meter` | `dsh-token-meter` | Replay-aware token measurement service (ctx.tokenMeter) for the DeepSeek Harness |

### packages/lsp/ — 语言服务器接缝 + lsp 工具

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/lsp/lsp` | `dsh-lsp` | Abstract LSP capability seam (ctx.lsp) for the DeepSeek Harness — language-server provider registry keyed by branded id and extension mapping, order-independent per-query selection, normalized definition/references/implementation/hover requests and results, and the LspError taxonomy |
| `packages/lsp/lsp-stdio` | `dsh-lsp-stdio` | Generic stdio language-server provider for the DeepSeek Harness LSP capability seam (ctx.lsp) — spawns configured servers, translates JSON-RPC, and serves transient-open goToDefinition/findReferences/goToImplementation/hover queries in the host filesystem namespace |
| `packages/lsp/tool-lsp` | `dsh-tool-lsp` | Model-facing lsp tool over the DeepSeek Harness LSP capability seam (ctx.lsp) — one read-only tool with goToDefinition/findReferences/goToImplementation/hover operations, one-based UTF-16 cursor coordinates, bounded location rendering, and hover normalization |

### packages/mcp/ — MCP 客户端（外部 MCP server 的工具挂到 ctx.tools）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/mcp/mcp-client` | `dsh-mcp-client` | MCP client bridge: connects to MCP servers and registers their tools on ctx.tools |

### packages/plan/ — 计划模式（登录态 + 用户审核退出）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/plan/plan-mode` | `dsh-plan-mode` | Logged per-agent plan mode with deployment guidance, a direct slash command, and a user-reviewed exit |

### packages/preset/ — 按 cordis.yml 预设做每会话 Agent 组合

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/preset/agent-presets` | `dsh-agent-presets` | Per-session agent composition from preset cordis.yml files for the DeepSeek Harness |
| `packages/preset/persona` | `dsh-persona` | Composition-authored deployment persona section for the DeepSeek Harness |

### packages/runtime-diagnostics/ — 运行时不变量注册表

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/runtime-diagnostics/invariants` | `dsh-invariants` | Registry service for package-owned DeepSeek Harness runtime invariants |

### packages/sandbox/ — 进程沙箱接缝 + bwrap/Seatbelt/Windows ACL 实现

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/sandbox/sandbox` | `dsh-sandbox` | Abstract process-sandbox seam (ctx.sandbox) for the DeepSeek Harness: same-world confinement vocabulary and the SandboxProvider contract |
| `packages/sandbox/sandbox-local` | `dsh-sandbox-local` | Local process-sandbox backends for the DeepSeek Harness sandbox seam: bwrap, the npm-distributed landlock-run launcher, macOS Seatbelt, or the Windows ACL restricted-token runner — functionally probed, fail-closed |
| `packages/sandbox/sandbox-policy` | `dsh-sandbox-policy` | Per-call sandbox policy resolver and current model context: deployment fallbacks plus each session's mode and workspace root, shared by every enforcing capability family |
| `packages/sandbox/sandbox-windows-acl` | `dsh-sandbox-windows-acl` | Windows ACL write-restriction sandbox backend (restricted-token spawn with capability-SID write allowlist) for the DeepSeek Harness sandbox seam |

### packages/schedule/ — 会话内定时/延时提醒

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/schedule/schedule` | `dsh-schedule` | Agent-scoped durable after, at, and fixed-rate reminders over the session event log |

### packages/sdk/ — 进程外 SDK（stdio JSON-RPC 协议/服务端/TS 客户端）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/sdk/client` | `dsh-sdk-client` | TypeScript client SDK for driving a DeepSeek Harness runtime subprocess over stdio JSON-RPC: the DeepSeekHarness high-level turns API and the lower-level HarnessClient |
| `packages/sdk/protocol` | `dsh-sdk-protocol` | Shared wire protocol for the DeepSeek Harness SDK runtime: the newline-delimited JSON-RPC stdio transport and the named request, result, and notification types spoken between the runtime server and SDK clients |
| `packages/sdk/server` | `dsh-sdk-jsonrpc-server` | Stdio JSON-RPC server plugin for out-of-process DeepSeek Harness SDK clients |

### packages/session/ — 会话数据设施：持久化(JSONL/SQLite)、投影、标题、遥测

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/session/session-checkpoint-policy` | `dsh-session-checkpoint-policy` | Semantic session durability checkpoints before model requests and tool side effects |
| `packages/session/session-persistence` | `dsh-session-persistence` | Abstract durable session persistence seam (ctx.sessionPersistence) for the DeepSeek Harness |
| `packages/session/session-persistence-jsonl` | `dsh-session-persistence-jsonl` | JSONL durable session persistence backend for the DeepSeek Harness |
| `packages/session/session-persistence-sqlite` | `dsh-session-persistence-sqlite` | SQLite durable session persistence with physical chunk-row packing |
| `packages/session/session-projection` | `dsh-session-projection` | Session-projection seam: the merge-extensible projection type table, the provider contract, and the ctx.sessionProjections registry serving whole current values of log-derived per-session state |
| `packages/session/session-projection-cache` | `dsh-session-projection-cache` | Persisted projection cache (ctx.sessionProjectionCache): durable per-session projection checkpoints over the domain data form, throttled write-behind, and the cold-read ladder (cache row + persistence tail replay) |
| `packages/session/session-stats` | `dsh-session-stats` | Whole-log conversation counts and wall times projection (sessionStats) for the DeepSeek Harness |
| `packages/session/session-telemetry` | `dsh-session-telemetry` | SessionTelemetryBackend seam for the DeepSeek Harness: session-event capture, projection, redaction, and handoff to a reporting backend |
| `packages/session/session-telemetry-otel` | `dsh-session-telemetry-otel` | OpenTelemetry backend for the DeepSeek Harness telemetry seam: hands captured session records to the OTel JS SDK's log pipeline |
| `packages/session/session-title` | `dsh-session-title` | Log-backed session title service and provider registry for the DeepSeek Harness |
| `packages/session/session-title-all-prompts-llm` | `dsh-session-title-all-prompts-llm` | All-user-messages LLM provider plugin for DeepSeek Harness session titles |
| `packages/session/session-title-first-prompt-llm` | `dsh-session-title-first-prompt-llm` | First-message LLM provider plugin for DeepSeek Harness session titles |
| `packages/session/session-title-llm` | `dsh-session-title-llm` | Shared LLM generation policy for DeepSeek Harness session-title providers |

### packages/session-query/ — 会话历史查询（SQLite FTS5）+ 模型侧查询工具 + 导出

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/session-query/session-log-export` | `dsh-session-log-export` | Web Session-log export command and shared download dialog |
| `packages/session-query/session-query` | `dsh-session-query` | Combined session query service contract with concrete reads, traces, and filters |
| `packages/session-query/session-query-sqlite` | `dsh-session-query-sqlite` | Concrete ctx.sessionQuery backend with SQLite FTS5 search |
| `packages/session-query/tool-session-query` | `dsh-tool-session-query` | Workspace-authorized model-facing session history search, trace, and event read tools |

### packages/settings/ — 用户设置接缝 + settings.yaml 文件后端

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/settings/settings` | `dsh-settings` | Abstract user-settings seam (ctx.settings) for the DeepSeek Harness |
| `packages/settings/settings-file` | `dsh-settings-file` | File-backed settings provider (settings.yaml) for the DeepSeek Harness |

### packages/shell/ — bash/pwsh 执行接缝 + 工具（本地/沙箱/持久 PTY）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/shell/bash-local` | `dsh-bash-local` | Local-subprocess implementation of the DeepSeek Harness bash executor seam |
| `packages/shell/bash-sandbox` | `dsh-bash-sandbox` | Sandbox-consuming implementation of the DeepSeek Harness bash executor seam (confines every command via ctx.sandbox, reports denial/enforcement result facts) |
| `packages/shell/pwsh-local` | `dsh-pwsh-local` | Local PowerShell implementation of the DeepSeek Harness bash executor seam |
| `packages/shell/pwsh-sandbox` | `dsh-pwsh-sandbox` | Sandbox-consuming implementation of the DeepSeek Harness PowerShell executor seam (confines every command via ctx.sandbox, reports denial/enforcement result facts) |
| `packages/shell/shell` | `dsh-shell` | Abstract bash executor seam (ctx.shell) for the DeepSeek Harness |
| `packages/shell/shell-env` | `dsh-shell-env` | Tool-independent managed DSH_* shell environment registry |
| `packages/shell/tool-bash` | `dsh-tool-bash` | Model-facing bash tool with optional generic background-job and sandbox-escalation support |
| `packages/shell/tool-bash-persistent` | `dsh-tool-bash-persistent` | Model-facing owner-scoped persistent Bash tool backed by the Harness PTY service |
| `packages/shell/tool-pwsh` | `dsh-tool-pwsh` | Model-facing pwsh tool over the bash executor seam |
| `packages/shell/tool-pwsh-persistent` | `dsh-tool-pwsh-persistent` | Model-facing owner-scoped persistent PowerShell tool backed by the Harness PTY service |

### packages/skill/ — 技能提供者注册 + 本地技能 + 技能工具

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/skill/skill` | `dsh-skill` | Agent skill provider registry for the DeepSeek Harness |
| `packages/skill/skill-badge` | `dsh-skill-badge` | Bundled dsh badge skill provider for DeepSeek Harness |
| `packages/skill/skill-filesystem` | `dsh-skill-filesystem` | Local filesystem skill provider for the DeepSeek Harness |
| `packages/skill/tool-skill` | `dsh-tool-skill` | Model-facing skill loading tool for the DeepSeek Harness |

### packages/spill/ — 超大工具结果的落盘暂存

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/spill/spill` | `dsh-spill` | Abstract spill storage seam (ctx.spillStore) for the DeepSeek Harness — save oversized tool text and return a retrieval locator |
| `packages/spill/spill-local` | `dsh-spill-local` | Local-filesystem implementation of the DeepSeek Harness spill storage seam (private session-scoped files) |
| `packages/spill/spill-policy` | `dsh-spill-policy` | Tool-result spill policy for the DeepSeek Harness — replaces oversized plain-text tool results with a retained preview plus a spill-file path (no service API) |

### packages/storage/ — 通用 KV 存储枢纽（JSON/SQLite + 域数据形态）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/storage/storage` | `dsh-storage` | Storage hub (ctx.storage): named backend registry plus mounted data-form facilities for the DeepSeek Harness |
| `packages/storage/storage-domain` | `dsh-storage-domain` | Domain data form (ctx.storage.domain): schema-validated, event-emitting KV domains over storage backends for the DeepSeek Harness |
| `packages/storage/storage-json` | `dsh-storage-json` | JSON file KV storage backend for the DeepSeek Harness storage hub |
| `packages/storage/storage-sqlite` | `dsh-storage-sqlite` | SQLite storage backend (kv facet) for the DeepSeek Harness storage hub |

### packages/subagent/ — 子代理接缝 + 各后端(claude-code/codex/acp/sdk/进程内) + 委派工具

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/subagent/subagent` | `dsh-subagent` | Abstract subagent seam (ctx.subagents): named-provider registry for delegating to child agents |
| `packages/subagent/subagent-acp` | `dsh-subagent-acp` | Out-of-process ACP subagent backend: drives a child agent in a spawned subprocess over the Agent Client Protocol |
| `packages/subagent/subagent-claude-code` | `dsh-subagent-claude-code` | One-shot Claude Code subagent provider over the official Agent SDK |
| `packages/subagent/subagent-codex` | `dsh-subagent-codex` | One-shot Codex subagent provider over the official app-server protocol |
| `packages/subagent/subagent-dsh-sdk` | `dsh-subagent-dsh-sdk` | Out-of-process SDK subagent backend: drives a child DeepSeek Harness runtime subprocess over stdio JSON-RPC through the TypeScript SDK client |
| `packages/subagent/subagent-fork-in-process` | `dsh-subagent-fork-in-process` | In-process fork subagent backend: runs a child agent seeded with a prefix of the parent's log |
| `packages/subagent/subagent-in-process-driver` | `dsh-subagent-in-process-driver` | Shared in-process subagent run driver: drives a child agent on ctx.agents (used by the spawn and fork backends) |
| `packages/subagent/subagent-spawn-in-process` | `dsh-subagent-spawn-in-process` | In-process spawn subagent backend: runs a fresh child agent on ctx.agents |
| `packages/subagent/tool-subagent` | `dsh-tool-subagent` | Model-facing subagent delegation tool over the ctx.subagents seam |
| `packages/subagent/tool-subagent-control` | `dsh-tool-subagent-control` | Globally named send_message, interrupt_agent, and list_agents tools over ctx.subagents continuations |
| `packages/subagent/tool-subagent-report` | `dsh-tool-subagent-report` | Child-scoped report tool over ctx.subagents continuations |

### packages/subprocess/ — 子进程接缝（进程组、输出限额、升级杀）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/subprocess/subprocess` | `dsh-subprocess` | Subprocess seam (ctx.subprocess) for the DeepSeek Harness — managed process groups, bounded spill-backed output, and escalated kills behind one abstract service |
| `packages/subprocess/subprocess-local` | `dsh-subprocess-local` | Local-subprocess implementation of the DeepSeek Harness subprocess seam |

### packages/task-surface/ — 任务面板声明式模型（浏览器安全的投影）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/task-surface/task-surface` | `dsh-task-surface` | Browser-safe declarative Task Surface model, parser, and active-session projection |

### packages/terminal/ — 常驻 PTY 终端接缝 + 六个 terminal 工具

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/terminal/terminal` | `dsh-terminal` | Persistent PTY session seam for the DeepSeek Harness — owner-scoped ids, backend registry, interactive sends, reads, signals, and awaited cleanup |
| `packages/terminal/terminal-bash` | `dsh-terminal-bash` | Persistent shell PTY backend over the DeepSeek Harness subprocess terminal primitive |
| `packages/terminal/tool-terminal` | `dsh-tool-terminal` | Six model-facing persistent PTY tools with owner isolation and generic background-job integration |

### packages/test-support/ — 测试基建（回放假模型、mock LLM 服务、jsdom 运行时…）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/test-support/acp-snapshot` | `dsh-acp-snapshot` | ACP test kit: shared subprocess launcher, snapshot scenario harness, expected-output normalizers, and suite factory |
| `packages/test-support/agent-loop-testkit` | `dsh-agent-loop-testkit` | Shared prerequisite mounting for tests that exercise the concrete agent loop |
| `packages/test-support/client-runtime` | `dsh-client-test-runtime` | jsdom slot test runtime: real Cordis Context + SlotRegistry + UI renderer with test-owned session/workspace doubles for feature specs |
| `packages/test-support/llm-mock-server` | `dsh-llm-mock-server` | Scriptable OpenAI-compatible HTTP/SSE fault server for LLM recovery tests |
| `packages/test-support/llm-replay` | `dsh-llm-replay` | Replay LLM plugin: short-circuits llm/stream with model chunks reconstructed from a recorded session JSONL (keyless snapshot tests) |
| `packages/test-support/loader-smoke` | `dsh-loader-smoke` | Shared subprocess and direct-agent harness for keyless real-Loader example smoke tests |

### packages/todo/ — todo_write 工具

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/todo/tool-todo` | `dsh-tool-todo` | Model-facing todo_write tool over the DeepSeek Harness event-sourced session log |

### packages/typert/ — 类型图生成器/加载器/注册表（包反射元数据）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/typert/generator` | `dsh-typert-generator` | TypeScript project analyzer and model-driven Typert artifact generator |
| `packages/typert/loader` | `dsh-typert-loader` | Loader integration for generated Typert package contributions |
| `packages/typert/protocol` | `dsh-typert-protocol` | Compiler-independent Remote metadata and Typert provider protocols |
| `packages/typert/registry` | `dsh-typert-registry` | Runtime registry for generated package reflection and Zod schemas |

### packages/util/ — 零依赖小工具（原子写、超时、品牌类型…）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/util/atomic-write` | `dsh-atomic-write` | Zero-dependency atomic file replacement: exclusive-create random-suffix temp + rename carrying the caller-stated permissions (writeFileAtomic) |
| `packages/util/brand` | `dsh-brand` | Type-only Branded<B> nominal-typing primitive for the DeepSeek Harness |
| `packages/util/home-paths` | `dsh-home-paths` | Shared filesystem path helpers for the DeepSeek Harness |
| `packages/util/launch-environment` | `dsh-launch-environment` | Immutable DeepSeek Harness launch environment that records which layer supplied each value |
| `packages/util/native-command` | `dsh-native-command` | Zero-dependency no-shell execFile runner for host-native OS integrations: utf8 stdio capture, abort propagation, Windows hide |
| `packages/util/output-retention` | `dsh-output-retention` | Zero-dependency bounded-retention primitive: ItemRetainer/TextRetainer + neutral notice helpers (what did we keep, what did we omit) |
| `packages/util/timeout` | `dsh-timeout` | Zero-dependency timeout/deadline primitive: clampTimeout, deadline, timeoutOf, TimeoutReason (timing + classification only, no termination) |

### packages/web/ — 联网能力：web_search/web_fetch 工具 + DeepSeek/Exa/Perplexity/HTTP 提供者

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/web/tool-web` | `dsh-tool-web` | Model-facing web tools (web_search, web_fetch) over the DeepSeek Harness web capability seam (ctx.web) |
| `packages/web/web` | `dsh-web` | Abstract web access capability seam (ctx.web) for the DeepSeek Harness — search/fetch provider registry, registration-order-independent selection, request/result vocabulary, and the WebError taxonomy |
| `packages/web/web-fetch-http` | `dsh-web-fetch-http` | Anonymous public HTTP(S) fetch provider for the DeepSeek Harness web capability seam (ctx.web) |
| `packages/web/web-search-deepseek` | `dsh-web-search-deepseek` | DeepSeek-backed search provider (native web_search via the Anthropic-compatible API) for the DeepSeek Harness web capability seam (ctx.web) |
| `packages/web/web-search-exa` | `dsh-web-search-exa` | Exa-backed search provider for the DeepSeek Harness web capability seam (ctx.web) |
| `packages/web/web-search-perplexity` | `dsh-web-search-perplexity` | Perplexity-backed search provider for the DeepSeek Harness web capability seam (ctx.web) |

### packages/workflow/ — 工作流引擎（worker 线程跑编排脚本）+ 工具

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/workflow/tool-ralph` | `dsh-tool-ralph` | Model-facing fresh-agent Ralph loop over the workflow and subagent seams |
| `packages/workflow/tool-workflow` | `dsh-tool-workflow` | Model-facing workflow tool: run a JavaScript orchestration script over ctx.workflowEngine |
| `packages/workflow/workflow` | `dsh-workflow` | Workflow capability seam: ctx.workflowEngine service, run vocabulary, and workflow/* events |
| `packages/workflow/workflow-worker-thread` | `dsh-workflow-worker-thread` | worker-thread workflow engine: executes model-written orchestration scripts off the host event loop, bridging agent() calls back to ctx.subagents |

### packages/workspace/ — 工作区实体注册（会话挂接）

| 目录 | 包名 | 说明 |
|---|---|---|
| `packages/workspace/workspace` | `dsh-workspace` | Workspace entity registry (ctx.workspaceRegistry): durable workspace records with validated session attachment over the domain data form for the DeepSeek Harness |

### apps/ — 应用入口

| 目录 | 包名 | 说明 |
|---|---|---|
| `apps/cli` | `dsh` | dsh CLI: profile boot, plugin management, and the browser UI alias |
| `apps/desktop` | `dsh-desktop` | Minke desktop shell for DeepSeek Harness |
| `apps/web` | `dsh-web-frontend` | Web application entry: vite build over the @deepseek-ai/dsh-client-web shell library; dist/ served by apps/cli's dsh web |

## 六、维护约定

1. 新增包：在第五节对应域的表里加一行（目录 | 名 | 一句话说明）。
2. 移动/重命名包：同步速查表（第二节）里的路径。
3. 根脚本增删：同步第四节命令表。
4. 本表不入 docs/ 三件套体系（.md/.zh.md/.i18n.yaml），是工作索引而非发布文档。
