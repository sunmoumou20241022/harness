# Docker 搜索引擎：SearXNG MCP 示例

[English](README.md) | 中文

一份**默认关闭的参考配置**：把一个跑在 Docker 上的 [SearXNG](https://docs.searxng.org) 搜索引擎通过 [`mcp-searxng`](https://github.com/ihor-sokoliuk/mcp-searxng) MCP 桥接器接入 DSH。DSH 自己直接 `docker run` 拉起 MCP 子进程，**不依赖任何外部 AI 客户端**（Claude Code、Codex 等）的 MCP 配置。

第三方配置仅作互操作参考；收录不代表 DeepSeek 的认可、推荐、合作关系或持续支持承诺。

## 架构

```text
dsh (dsh-mcp-client plugin)
  │  stdio (docker run -i --rm isokoliuk/mcp-searxng:latest)
  ▼
mcp-searxng container — owned by the dsh plugin lifecycle: spawned on connect, stopped on dispose
  │  HTTP JSON API (SEARXNG_URL = http://host.docker.internal:8888)
  ▼
dsh-searxng container — long-running metasearch engine aggregating Bing/Google/DuckDuckGo/…
```

（上图：dsh 通过 stdio 把 mcp-searxng 容器当作 MCP 子进程拉起；后者再通过 HTTP JSON API 访问长驻的 SearXNG 搜索引擎容器。）

DSH 负责解析 Cordis overlay、以 stdio 方式 spawn 配置的 docker 命令、发现 MCP 工具并以 `mcp__searxng__<tool>` 公开。DSH **不负责**拉取镜像、启动 SearXNG 实例或配置引擎——这些由 `setup.command` 一次性完成。stdio 桥接器启动子进程前会移除凭据形态的环境变量和所有 `DSH_*` 变量，所以 `SEARXNG_URL` 必须放在配置项的 `config.env` 里经 `-e` 传入。

## 模型看到的工具

| 公开名称 | 用途 |
|---|---|
| `mcp__searxng__searxng_web_search` | 网页搜索（分页、时间/语言过滤、相关性阈值） |
| `mcp__searxng__searxng_search_suggestions` | 查询自动补全 |
| `mcp__searxng__searxng_instance_info` | 探测实例的引擎/类目能力 |
| `mcp__searxng__web_url_read` | 读 URL 转 Markdown（含 PDF 文本抽取） |

已验证版本：`mcp-searxng 2.1.0`（npm 包与 Docker 镜像同源）；SearXNG 官方镜像 `searxng/searxng:latest`。

## 一键安装（macOS）

双击本目录下的 `setup.command`，或：

```sh
cd examples/docker-search-mcp && ./setup.command
```

脚本会：拉取两个镜像 → 写 SearXNG 设置（启用 JSON API）→ 启动 `dsh-searxng` 容器（`127.0.0.1:8888`，开机自启）→ 验证 JSON 端点 → 把补丁行写进 `~/.dsh/cordis.patch.yml`（命令行 dsh）和 `~/Library/Application Support/Minke/dsh/cordis.patch.yml`（Minke 桌面版）。正在运行的 dsh 会热加载补丁；没生效就重启。

## 手动安装

（代码块与英文版逐字一致，便于直接复制执行。）

```sh
# 1. SearXNG settings (the JSON API MUST be enabled or the bridge gets 403)
mkdir -p ~/.dsh/searxng
cp examples/docker-search-mcp/searxng-settings.yml ~/.dsh/searxng/settings.yml
# replace secret_key with a random value: openssl rand -hex 32

# 2. Start SearXNG (long-running container)
docker run -d --name dsh-searxng --restart unless-stopped \
  -p 127.0.0.1:8888:8080 \
  -v ~/.dsh/searxng/settings.yml:/etc/searxng/settings.yml:ro \
  searxng/searxng:latest

# 3. Verify the JSON endpoint
curl 'http://127.0.0.1:8888/search?q=test&format=json'

# 4. Enable for one run (any surface):
dsh web --patch "$PWD/examples/docker-search-mcp/searxng.cordis.yml"

# 5. Enable permanently: merge the single insert block from searxng.cordis.yml
#    into $DSH_HOME/cordis.patch.yml (every profile) or
#    $DSH_HOME/profiles/<name>/cordis.patch.yml (one profile).
#    Do not copy over an existing file — it may already contain unrelated user patches.
```

## 已验证的启动链路

仓库沙箱内以等价形态做过端到端验证（沙箱无 docker，用一个记录调用的 docker shim 执行与镜像同版本的 `mcp-searxng@2.1.0`，指向本地伪造的 SearXNG JSON 端点；shim 之上的每一层——插件 apply、StdioClientTransport 拉起 `docker run -i --rm -e SEARXNG_URL isokoliuk/mcp-searxng:latest`、MCP 握手、工具注册、真实 callTool——全部为真实代码路径），三项断言全部通过：dsh 确实以补丁行的原始参数 spawn docker 命令；四个工具以 `mcp__searxng__*` 注册；一次搜索调用穿过整条链路返回结果。真机上唯一的差异是 `docker` 为真实的 Docker Desktop。

## 常见问题

**Docker Hub 拉取慢或失败（国内网络）**：Docker Desktop → Settings → Docker Engine，给 JSON 加 `"registry-mirrors": ["https://docker.m.daocloud.io"]`（或你惯用的镜像加速地址）后 Apply & Restart，再重跑 `setup.command`。

**搜索结果为空或很少**：SearXNG 默认引擎里 Google/DuckDuckGo 在无代理网络下不可达——它们只会被记为 unresponsive，结果仍来自可达引擎（如 Bing）。要固定引擎集，编辑 `~/.dsh/searxng/settings.yml`，把 `use_default_settings: true` 换成显式 `engines:` 列表（示例见 `searxng-settings.yml` 注释），然后 `docker restart dsh-searxng`。

**403 Forbidden from SearXNG**：JSON 格式没启用——`settings.yml` 里 `search.formats` 必须含 `json`（`setup.command` 生成的配置已含）。

**怎么换成别的搜索 MCP**：`searxng.cordis.yml` 的行是通用形态——`command: docker`、`args: [run, …, <镜像>]`。任何以 stdio MCP 服务器为入口的 Docker 镜像都能这样接（比如之前在别的客户端里用过的搜索 MCP），改 `command`/`args`/`env` 即可，`serverName` 决定工具前缀。

## 卸载

```sh
docker rm -f dsh-searxng                 # stop and remove the SearXNG container
# remove the mcp-searxng insert block from ~/.dsh/cordis.patch.yml and
# ~/Library/Application Support/Minke/dsh/cordis.patch.yml (tools disappear on hot reload)
docker rmi searxng/searxng:latest isokoliuk/mcp-searxng:latest   # optional: remove images
```

（即：停掉并删除 SearXNG 容器；从两个 cordis.patch.yml 里删掉 `mcp-searxng` 的 insert 块，dsh 热加载后工具消失；最后一行可选——删除两个镜像。）
