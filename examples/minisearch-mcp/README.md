# MiniSearch MCP Adapter

[English](README.md) | [中文](README.zh.md)

An **opt-in reference config** for wiring an already-running [felladrin/MiniSearch](https://github.com/felladrin/MiniSearch) container (the self-hosted search platform bundling SearXNG + a reranker) into DSH as MCP tools. MiniSearch ships no MCP endpoint of its own, so `minisearch-mcp.mjs` — a dependency-light stdio MCP adapter — speaks MiniSearch's HTTP API (token handshake, argon2id hashing, rate-limit handling) and republishes it as two tools.

Third-party configuration is provided for interoperability only; inclusion implies no endorsement, recommendation, partnership, or ongoing support from DeepSeek.

## Architecture

```text
dsh (dsh-mcp-client plugin)
  │  stdio (node examples/minisearch-mcp/minisearch-mcp.mjs)
  ▼
minisearch-mcp adapter — plain node child owned by the plugin lifecycle
  │  HTTP JSON API on localhost (token → argon2id hash → /search/text, /page-content)
  ▼
MiniSearch container — the user's own long-running instance (e.g. `docker run -d -p 7860:7860 ghcr.io/felladrin/minisearch`)
```

DSH does **not** own the MiniSearch container here — it only spawns the `node` adapter. The adapter's single dependency is [hash-wasm](https://github.com/Daninet/hash-wasm) (pure WebAssembly, no native build), installed by `setup.command` via `npm install` in this directory.

## Tools the model sees

| Public name | Purpose |
|---|---|
| `mcp__minisearch__web_search` | Web search via MiniSearch's bundled SearXNG (multi-engine, server-side reranking) |
| `mcp__minisearch__read_pages` | Read 1–6 URLs and extract the passages most relevant to a query |

## One-click install (macOS)

Double-click `setup.command` in this directory, or:

```sh
cd examples/minisearch-mcp && ./setup.command
```

The script: installs the one dependency → detects your MiniSearch container and port (docker ps, then port probing; offers to start one if none is found) → runs the adapter self-test against the real instance (token + argon2 + one real search + one page read) → appends the insert block to `~/.dsh/cordis.patch.yml` (CLI dsh) and `~/Library/Application Support/Minke/dsh/cordis.patch.yml` (Minke desktop), idempotently. A running dsh hot-reloads the patch; otherwise restart it.

## Manual install

```sh
# 1. Install the adapter dependency (pure wasm, no native builds)
cd examples/minisearch-mcp && npm install

# 2. Sanity-check against a running instance
node minisearch-mcp.mjs --self-test

# 3. Enable for one run:
dsh web --patch "$PWD/examples/minisearch-mcp/minisearch.cordis.yml"

# 4. Enable permanently: merge the single insert block from minisearch.cordis.yml
#    into $DSH_HOME/cordis.patch.yml (every profile) or
#    $DSH_HOME/profiles/<name>/cordis.patch.yml (one profile).
#    Do not copy over an existing file — it may already contain unrelated user patches.
```

## Verified chain

The repository sandbox ran two layers of verification against a faithful mock of MiniSearch's HTTP API (real argon2id verification, per-IP rate limiting, token rotation) — every layer above the HTTP boundary is real code:

- **Full-stack (9/9)**: the real `dsh-mcp-client` plugin boots the adapter through the real `@modelcontextprotocol/sdk` `StdioClientTransport`; both tools register as `mcp__minisearch__*`; `web_search` and `read_pages` execute through the real tool pipeline (`ctx.tools.execute`) and return results; the JSON Schema projects into the tool parameters.
- **Protocol (17/17)**: initialize/tools-list/tools/call; invalid arguments surface as `isError` results; unknown methods answer `-32601`; malformed stdin does not kill the server; a server-side token rotation is survived by re-fetching `/api/config`; a 429 rate-limit rejection is retried after backoff.

On a real machine the only difference is that MiniSearch is the actual Docker container.

## FAQ

**401 / "Invalid token" after a MiniSearch restart**: the adapter re-keys from `/api/config` on the next call; the first call after rotation pays one rejected request. No action needed.

**429 "Too many requests"**: MiniSearch rate-limits to 10 requests per 10 s per IP; the adapter retries once after a short backoff. Sustained bursts surface as an `isError` tool result — the model sees it and can slow down.

**MiniSearch bound to a non-default port**: `setup.command` detects the published port from `docker ps`; for manual setup, set `MINISEARCH_URL` in the env block of the insert (e.g. `http://localhost:4545`).

**Want images too?**: `/search/images` exists but returns thumbnail data URLs (very large payloads); the adapter deliberately exposes text search + page reading only.

## Uninstall

```sh
# remove the minisearch-mcp insert block from ~/.dsh/cordis.patch.yml and
# ~/Library/Application Support/Minke/dsh/cordis.patch.yml (tools disappear on hot reload)
# optional: remove examples/minisearch-mcp/node_modules
```
