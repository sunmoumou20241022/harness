# MiniSearch MCP 适配器

[English](README.md) | 中文

一份**默认关闭的参考配置**：把一个已经在跑的 [felladrin/MiniSearch](https://github.com/felladrin/MiniSearch) 容器（自托管搜索平台，内置 SearXNG + 重排器）接进 DSH，变成 MCP 工具。MiniSearch 本身不提供 MCP 端点，所以 `minisearch-mcp.mjs`——一个轻依赖的 stdio MCP 适配器——负责说 MiniSearch 的 HTTP 协议（token 握手、argon2id 哈希、限速处理），再以两个工具的形式发布出来。

第三方配置仅作互操作参考；收录不代表 DeepSeek 的认可、推荐、合作关系或持续支持承诺。

## 架构

```text
dsh (dsh-mcp-client plugin)
  │  stdio (node examples/minisearch-mcp/minisearch-mcp.mjs)
  ▼
minisearch-mcp 适配器 — 普通 node 子进程，随插件生命周期启停
  │  localhost HTTP JSON API（token → argon2id 哈希 → /search/text、/page-content）
  ▼
MiniSearch 容器 — 用户自己的长驻实例（如 `docker run -d -p 7860:7860 ghcr.io/felladrin/minisearch`）
```

DSH 在这里**不接管任何容器**——只 spawn 一个 `node` 适配器。适配器唯一依赖是 [hash-wasm](https://github.com/Daninet/hash-wasm)（纯 WebAssembly，无原生编译），由 `setup.command` 在本目录 `npm install` 装好。

## 模型看到的工具

| 公开名称 | 用途 |
|---|---|
| `mcp__minisearch__web_search` | 网页搜索（MiniSearch 内置 SearXNG 聚合多引擎，服务端重排） |
| `mcp__minisearch__read_pages` | 读 1–6 个 URL，抽取与问题最相关的段落 |

## 一键安装（macOS）

双击本目录下的 `setup.command`，或：

```sh
cd examples/minisearch-mcp && ./setup.command
```

脚本会：装好唯一依赖 → 探测你的 MiniSearch 容器和端口（先 docker ps，再端口探测；没有就提议帮你启动一个）→ 用适配器对真实实例跑一次完整自检（token + argon2 + 真实搜索一次 + 读一次页面）→ 幂等地把 insert 块追加进 `~/.dsh/cordis.patch.yml`（命令行 dsh）和 `~/Library/Application Support/Minke/dsh/cordis.patch.yml`（Minke 桌面版）。正在运行的 dsh 会热加载补丁；没生效就重启。

## 手动安装

```sh
# 1. 安装适配器依赖（纯 wasm，无原生编译）
cd examples/minisearch-mcp && npm install

# 2. 对着运行中的实例做一次自检
node minisearch-mcp.mjs --self-test

# 3. 单次启用：
dsh web --patch "$PWD/examples/minisearch-mcp/minisearch.cordis.yml"

# 4. 永久启用：把 minisearch.cordis.yml 里唯一的 insert 块合并进
#    $DSH_HOME/cordis.patch.yml（所有 profile）或
#    $DSH_HOME/profiles/<name>/cordis.patch.yml（单个 profile）。
#    不要整文件覆盖——已有的文件里可能有别的用户补丁。
```

## 已验证的链路

仓库沙箱里对着一个忠实复刻 MiniSearch HTTP API 的 mock（真 argon2id 校验、按 IP 限速、token 轮换）跑了两层验证——HTTP 边界之上的每一层都是真实代码：

- **全栈（9/9）**：真实 `dsh-mcp-client` 插件经真实 `@modelcontextprotocol/sdk` `StdioClientTransport` 拉起适配器；两个工具以 `mcp__minisearch__*` 注册；`web_search` 与 `read_pages` 穿过真实工具管线（`ctx.tools.execute`）执行并返回结果；JSON Schema 正确投影为工具参数。
- **协议（17/17）**：initialize/tools-list/tools/call；非法参数以 `isError` 结果返回；未知方法回答 `-32601`；stdin 收到垃圾行不会杀死服务端；服务端 token 轮换后通过重新拉取 `/api/config` 自动恢复；429 限速被退避重试化解。

真机上唯一的差异是 MiniSearch 换成了真实的 Docker 容器。

## 常见问题

**MiniSearch 重启后 401 / "Invalid token"**：适配器会在下一次调用时自动从 `/api/config` 重新取 token；轮换后的第一次调用会付出一次被拒请求，无需处理。

**429 "Too many requests"**：MiniSearch 按 IP 限速 10 次 / 10 秒；适配器会退避后重试一次。持续突发会以 `isError` 工具结果暴露——模型看得见，可以自己放慢。

**MiniSearch 映射到了非默认端口**：`setup.command` 会从 `docker ps` 识别发布端口；手动安装时改 insert 块 env 里的 `MINISEARCH_URL`（如 `http://localhost:4545`）。

**想要图片搜索？**：`/search/images` 存在，但返回的是缩略图 data URL（载荷极大）；适配器刻意只提供文本搜索 + 读页面。

## 卸载

```sh
# 从 ~/.dsh/cordis.patch.yml 和 ~/Library/Application Support/Minke/dsh/cordis.patch.yml
# 删掉 minisearch-mcp 的 insert 块（热加载后工具消失）
# 可选：删除 examples/minisearch-mcp/node_modules
```
