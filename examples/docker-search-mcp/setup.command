#!/bin/zsh
#
# DSH Docker 搜索引擎一键安装
# 双击此文件即可：拉镜像 → 起 SearXNG 容器 → 验证 JSON API → 写入 DSH 补丁。
#
# 架构（全部跑在 Docker 上，不依赖任何外部 AI 客户端）：
#   dsh ──stdio──> mcp-searxng 容器（按需拉起/停止，由 dsh 插件生命周期管理）
#                    │  HTTP JSON API
#                    ▼
#                dsh-searxng 容器（长驻搜索引擎，聚合 Bing/Google 等引擎）
#
set -u

SEARXNG_PORT=8888
CONTAINER_NAME=dsh-searxng
EXAMPLE_DIR="${0:A:h}"
DSH_DIR="$HOME/.dsh"
MINKE_DIR="$HOME/Library/Application Support/Minke/dsh"
PATCH_ID='mcp-searxng'

echo "============================"
echo "  DSH Docker 搜索引擎安装"
echo "============================"
echo ""

# ── [1/5] Docker 检查 ──
if ! command -v docker >/dev/null 2>&1; then
  echo "❌ 未找到 docker 命令。请先安装 Docker Desktop："
  echo "   https://www.docker.com/products/docker-desktop/"
  read "REPLY?按回车键关闭..."
  exit 1
fi
if ! docker info >/dev/null 2>&1; then
  echo "❌ Docker 守护进程未运行。请先启动 Docker Desktop，等它变成绿色后再重试。"
  read "REPLY?按回车键关闭..."
  exit 1
fi
echo "✓ Docker 正常 ($(docker --version | cut -d, -f1))"

# ── [2/5] 拉取镜像 ──
echo ""
echo "▶ [2/5] 拉取镜像（首次约 1-3 分钟；国内网络若失败，见 README 的镜像加速一节）..."
if ! docker pull searxng/searxng:latest; then
  echo "❌ searxng/searxng 拉取失败。常见原因：网络不通 Docker Hub。"
  echo "   解决：Docker Desktop → Settings → Docker Engine 里加 registry-mirrors，"
  echo "   或参考 README.zh.md 的「Docker Hub 拉取慢」一节。"
  read "REPLY?按回车键关闭..."
  exit 1
fi
if ! docker pull isokoliuk/mcp-searxng:latest; then
  echo "❌ isokoliuk/mcp-searxng 拉取失败（同上，检查网络/镜像加速）。"
  read "REPLY?按回车键关闭..."
  exit 1
fi
echo "✓ 两个镜像就绪"

# ── [3/5] 写 SearXNG 设置（启用 JSON API）──
echo ""
echo "▶ [3/5] 写入 SearXNG 设置 ($DSH_DIR/searxng/settings.yml)..."
mkdir -p "$DSH_DIR/searxng"
SECRET=$(openssl rand -hex 32 2>/dev/null || head -c 32 /dev/urandom | xxd -p -c 64)
cat > "$DSH_DIR/searxng/settings.yml" <<EOF
# 由 examples/docker-search-mcp/setup.command 生成。
# JSON 格式必须启用（mcp-searxng 依赖 format=json），limiter 关闭（单客户端地址）。
# 换引擎见 examples/docker-search-mcp/searxng-settings.yml 里的注释。
use_default_settings: true
server:
  secret_key: '${SECRET}'
  limiter: false
search:
  formats:
    - html
    - json
EOF
echo "✓ 设置已写入"

# ── [4/5] 启动/替换 SearXNG 容器 ──
echo ""
echo "▶ [4/5] 启动 SearXNG 容器（端口 127.0.0.1:${SEARXNG_PORT}）..."
if docker ps -a --format '{{.Names}}' | grep -qx "$CONTAINER_NAME"; then
  echo "  → 已存在同名容器，先移除旧实例..."
  docker rm -f "$CONTAINER_NAME" >/dev/null
fi
if ! docker run -d \
  --name "$CONTAINER_NAME" \
  --restart unless-stopped \
  -p "127.0.0.1:${SEARXNG_PORT}:8080" \
  -v "$DSH_DIR/searxng/settings.yml:/etc/searxng/settings.yml:ro" \
  searxng/searxng:latest >/dev/null; then
  echo "❌ SearXNG 容器启动失败。把上面的报错截图发给维护者。"
  read "REPLY?按回车键关闭..."
  exit 1
fi

# 等待 JSON API 就绪
echo -n "  → 等待搜索引擎就绪"
READY=0
for i in {1..30}; do
  sleep 2
  echo -n "."
  if curl -sf -m 3 "http://127.0.0.1:${SEARXNG_PORT}/search?q=smoke+test&format=json" >/dev/null 2>&1; then
    READY=1
    break
  fi
done
echo ""
if [ "$READY" != "1" ]; then
  echo "❌ SearXNG 60 秒内未就绪。排查命令："
  echo "   docker logs $CONTAINER_NAME --tail 50"
  read "REPLY?按回车键关闭..."
  exit 1
fi
echo "✓ SearXNG 已就绪，JSON API 正常"

# ── [5/5] 写入 DSH 补丁（CLI 与 Minke 桌面版各一份）──
echo ""
echo "▶ [5/5] 写入 DSH 补丁..."

install_patch() {
  local target_dir="$1"
  local patch_file="$target_dir/cordis.patch.yml"
  mkdir -p "$target_dir"
  if [ -f "$patch_file" ] && grep -q "$PATCH_ID" "$patch_file"; then
    echo "  ✓ 已配置，跳过：$patch_file"
    return 0
  fi
  if [ -f "$patch_file" ] && [ -s "$patch_file" ]; then
    # 已有别的补丁：确认文件是 YAML 列表再追加
    if ! head -20 "$patch_file" | grep -q '^[[:space:]]*-' && ! head -20 "$patch_file" | grep -q '^\['; then
      echo "  ⚠ 文件格式未知，跳过自动追加，请手动合并：$patch_file"
      return 0
    fi
    printf '\n' >> "$patch_file"
  fi
  cat >> "$patch_file" <<'EOF'
# Docker 搜索引擎（SearXNG）—— examples/docker-search-mcp
- insert:
    - id: mcp-searxng
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: searxng
        transport: stdio
        command: docker
        args:
          - run
          - '-i'
          - --rm
          - --add-host=host.docker.internal:host-gateway
          - -e
          - SEARXNG_URL
          - isokoliuk/mcp-searxng:latest
        env:
          SEARXNG_URL: 'http://host.docker.internal:8888'
        toolCallTimeoutMs: 30000
EOF
  echo "  ✓ 已写入：$patch_file"
}

install_patch "$DSH_DIR"
if [ -d "$HOME/Library/Application Support/Minke" ]; then
  install_patch "$MINKE_DIR"
else
  echo "  → 未检测到 Minke 桌面版数据目录，跳过（首次启动 Minke 后重跑本脚本即可补上）"
fi

echo ""
echo "============================"
echo "  ✅ 安装完成"
echo "============================"
echo ""
echo "接下来："
echo "  1. 正在运行的 dsh 会热加载补丁；没生效就重启 dsh（或 Minke）。"
echo "  2. 模型会看到 4 个新工具："
echo "     mcp__searxng__searxng_web_search      （网页搜索）"
echo "     mcp__searxng__searxng_search_suggestions（搜索建议）"
echo "     mcp__searxng__searxng_instance_info   （引擎/类目探测）"
echo "     mcp__searxng__web_url_read            （读网页转 Markdown）"
echo "  3. SearXNG 容器（$CONTAINER_NAME）开机自启，随 Docker Desktop 走。"
echo ""
echo "搜索无结果？容器是长驻的，但 dsh 每次启动才拉起 mcp-searxng 容器。"
echo "卸载方法见 README.zh.md。"
read "REPLY?按回车键关闭..."
