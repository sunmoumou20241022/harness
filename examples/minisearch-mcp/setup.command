#!/bin/zsh
#
# DeepSeek Harness — MiniSearch MCP 接入：一键安装 + 真机验证
#
# 做什么：
#   1. 安装适配器唯一的依赖（hash-wasm，纯 wasm，无原生编译）
#   2. 找到你在 Docker 里跑的 MiniSearch 实例（自动探测端口）
#   3. 用适配器对真实实例做一次完整自检（token + argon2 + 真实搜索 + 读页面）
#   4. 把接入补丁写进 dsh 的配置（~/.dsh 和 Minke 桌面版两处，幂等）
#
# 之后：正在运行的 dsh 会热加载新工具（mcp__minisearch__*）；没生效就重启 dsh。
#

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$SCRIPT_DIR" || exit 1

echo "============================"
echo "  MiniSearch → dsh 接入"
echo "============================"
echo ""

# ── [1/4] 依赖 ──
if ! command -v node >/dev/null 2>&1; then
  echo "❌ 找不到 node。先装好 Node.js (≥18) 再运行。"
  read "REPLY?按回车键关闭..."
  exit 1
fi
echo "▶ [1/4] 检查依赖 (hash-wasm)..."
if [ ! -d node_modules/hash-wasm ]; then
  npm install --no-audit --no-fund || {
    echo "❌ npm install 失败。把上面的报错截图发给助手。"
    read "REPLY?按回车键关闭..."
    exit 1
  }
fi
echo "  ✔ 依赖就绪 (node $(node -v))"
echo ""

# ── [2/4] 找 MiniSearch ──
echo "▶ [2/4] 探测 MiniSearch 实例..."

MINISEARCH_PORT=""

if command -v docker >/dev/null 2>&1; then
  echo "  docker 容器列表（含 minisearch 的行）:"
  docker ps --format '  {{.Names}}\t{{.Image}}\t{{.Ports}}' | tee /tmp/dsh_docker_ps.txt | grep -i "minisearch" || echo "  （没有名字/镜像含 minisearch 的运行中容器）"
  echo ""
  # 端口映射形如 127.0.0.1:7860->7860/tcp：取 "->" 左侧的宿主端口。
  # （不能用 tr -d ':->'：tr 会把中间的 "-" 当范围符号，端口号会残留尾巴）
  MINISEARCH_PORT=$(grep -i "minisearch" /tmp/dsh_docker_ps.txt 2>/dev/null | grep -oE '[0-9]+->' | head -1 | sed 's/->//')
  [[ "$MINISEARCH_PORT" =~ ^[0-9]+$ ]] || MINISEARCH_PORT=""
else
  echo "  （没装 docker 命令，直接探测端口）"
fi

# 提取到的端口必须真的应答 MiniSearch API 才算数；不对就清空，走下面的兜底探测
if [ -n "$MINISEARCH_PORT" ]; then
  curl -s -m 3 "http://localhost:$MINISEARCH_PORT/api/config" | grep -q "searchToken" || MINISEARCH_PORT=""
fi

# 端口探测兜底：MiniSearch 默认 7860
if [ -z "$MINISEARCH_PORT" ]; then
  for PORT in 7860 4545 3000 8080; do
    if curl -s -m 2 "http://localhost:$PORT/api/config" | grep -q "searchToken"; then
      MINISEARCH_PORT=$PORT
      break
    fi
  done
fi

if [ -z "$MINISEARCH_PORT" ]; then
  echo "⚠  没找到运行中的 MiniSearch。要不要现在帮你启动一个？"
  echo "   docker run -d --name minisearch --restart unless-stopped -p 7860:7860 ghcr.io/felladrin/minisearch"
  read "REPLY?启动吗？(Y/n) "
  if [[ "$REPLY" != "n" && "$REPLY" != "N" ]]; then
    docker run -d --name minisearch --restart unless-stopped -p 7860:7860 ghcr.io/felladrin/minisearch || {
      echo "❌ 启动失败（可能镜像拉取慢/失败，见上方报错）。"
      read "REPLY?按回车键关闭..."
      exit 1
    }
    MINISEARCH_PORT=7860
    echo "  等待实例就绪..."
    for i in {1..20}; do
      curl -s -m 2 "http://localhost:7860/api/config" | grep -q "searchToken" && break
      sleep 2
    done
  fi
fi

if [ -z "$MINISEARCH_PORT" ]; then
  echo ""
  echo "❌ 没有可用的 MiniSearch 实例，本次不写入配置。"
  echo "   装好后重新双击本脚本即可。"
  read "REPLY?按回车键关闭..."
  exit 1
fi

echo "  ✔ MiniSearch 在端口 $MINISEARCH_PORT"
echo "    http://localhost:$MINISEARCH_PORT/api/config → HTTP $(curl -s -o /dev/null -w '%{http_code}' -m 3 "http://localhost:$MINISEARCH_PORT/api/config")"
echo ""

# ── [3/4] 真机自检：完整走一遍 token + argon2 + 搜索 + 读页面 ──
echo "▶ [3/4] 适配器自检（对真实实例搜索一次）..."
if MINISEARCH_URL="http://localhost:$MINISEARCH_PORT" node "$SCRIPT_DIR/minisearch-mcp.mjs" --self-test; then
  echo "  ✔ 自检通过"
else
  echo "❌ 自检失败——实例不是 felladrin/MiniSearch，或端口不对。把上面的输出发给助手。"
  read "REPLY?按回车键关闭..."
  exit 1
fi
echo ""

# ── [4/4] 写入 dsh 配置（两处，幂等）──
echo "▶ [4/4] 写入 dsh 配置..."

NODE_BIN="$(command -v node)"
ADAPTER_PATH="$SCRIPT_DIR/minisearch-mcp.mjs"
MINISEARCH_URL_VALUE="http://localhost:$MINISEARCH_PORT"

write_patch() {
  local TARGET="$1"
  if [ -f "$TARGET" ] && grep -q "id: minisearch-mcp" "$TARGET"; then
    echo "  ✔ 已存在，跳过: $TARGET"
    return 0
  fi
  mkdir -p "$(dirname "$TARGET")"
  cat >> "$TARGET" <<EOF

# MiniSearch MCP adapter (added by examples/minisearch-mcp/setup.command)
- insert:
    - id: minisearch-mcp
      name: '@deepseek-ai/dsh-mcp-client'
      config:
        serverName: minisearch
        transport: stdio
        command: $NODE_BIN
        args:
          - $ADAPTER_PATH
        env:
          MINISEARCH_URL: '$MINISEARCH_URL_VALUE'
        toolCallTimeoutMs: 30000
EOF
  echo "  ✔ 已写入: $TARGET"
}

write_patch "$HOME/.dsh/cordis.patch.yml"
write_patch "$HOME/Library/Application Support/Minke/dsh/cordis.patch.yml"

echo ""
echo "============================"
echo "  完成 ✔"
echo "============================"
echo "模型会看到两个新工具："
echo "  mcp__minisearch__web_search   网页搜索（聚合多引擎，服务端重排）"
echo "  mcp__minisearch__read_pages   读 1-6 个网页并抽取相关段落"
echo ""
echo "正在运行的 dsh 会热加载；没生效就重启 dsh / Minke。"
echo "卸载：删掉两个 cordis.patch.yml 里 id 为 minisearch-mcp 的块。"
echo ""
read "REPLY?按回车键关闭..."
