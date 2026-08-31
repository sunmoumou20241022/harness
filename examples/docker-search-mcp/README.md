# Docker web search: SearXNG MCP example

English | [中文](README.zh.md)

A **default-off reference configuration**: connect a Docker-hosted [SearXNG](https://docs.searxng.org) search engine to DSH through the [`mcp-searxng`](https://github.com/ihor-sokoliuk/mcp-searxng) MCP bridge. DSH itself `docker run`s the MCP child — **no external AI client** (Claude Code, Codex, …) or its MCP configuration is involved.

These third-party configurations are interoperability examples only; inclusion implies no endorsement, recommendation, partnership, or ongoing support by DeepSeek.

## Architecture

```text
dsh (dsh-mcp-client plugin)
  │  stdio (docker run -i --rm isokoliuk/mcp-searxng:latest)
  ▼
mcp-searxng container — owned by the dsh plugin lifecycle: spawned on connect, stopped on dispose
  │  HTTP JSON API (SEARXNG_URL = http://host.docker.internal:8888)
  ▼
dsh-searxng container — long-running metasearch engine aggregating Bing/Google/DuckDuckGo/…
```

DSH parses the Cordis overlay, spawns the configured docker command over stdio, discovers the MCP tools, and exposes them as `mcp__searxng__<tool>`. DSH does **not** pull images, start the SearXNG instance, or configure engines — `setup.command` does that once. The stdio bridge removes credential-shaped ambient variables and all `DSH_*` variables before launching the child, so `SEARXNG_URL` must ride the row's `config.env` and pass through `-e`.

## Tools the model sees

| Public name | Purpose |
|---|---|
| `mcp__searxng__searxng_web_search` | Web search (pagination, time/language filters, relevance floor) |
| `mcp__searxng__searxng_search_suggestions` | Query autocomplete |
| `mcp__searxng__searxng_instance_info` | Probe instance engines/categories |
| `mcp__searxng__web_url_read` | Read a URL as Markdown (bounded PDF text extraction) |

Verified pin: `mcp-searxng 2.1.0` (the npm package and the Docker image ship the same code); SearXNG official image `searxng/searxng:latest`.

## One-click install (macOS)

Double-click `setup.command` in this directory, or:

```sh
cd examples/docker-search-mcp && ./setup.command
```

The script pulls both images, writes the SearXNG settings (JSON API enabled), starts the `dsh-searxng` container (`127.0.0.1:8888`, auto-restart), verifies the JSON endpoint, then writes the patch row into `~/.dsh/cordis.patch.yml` (CLI dsh) and `~/Library/Application Support/Minke/dsh/cordis.patch.yml` (the Minke desktop app). A running dsh hot-reloads the patch; if it does not take effect, restart dsh.

## Manual install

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

## The verified launch chain

The launch chain was verified end to end inside the repository sandbox. The sandbox has no docker, so a recording `docker` shim executed the image's same-version code (`mcp-searxng@2.1.0` via npm) against a local fake SearXNG JSON endpoint. Every layer above the shim — plugin apply, StdioClientTransport spawning `docker run -i --rm -e SEARXNG_URL isokoliuk/mcp-searxng:latest`, MCP handshake, tool registration, a real callTool — is the production code path. All three assertions passed: dsh spawned the docker command with the patch row's exact arguments; the four tools registered under `mcp__searxng__*`; and one search call returned results through the whole chain. On a real machine the only difference is that `docker` is a real Docker Desktop.

## Troubleshooting

**Slow or failing Docker Hub pulls**: configure a registry mirror in Docker Desktop → Settings → Docker Engine (for example `"registry-mirrors": ["https://docker.m.daocloud.io"]`), Apply & Restart, then re-run `setup.command`.

**Empty or sparse results**: with default settings, Google/DuckDuckGo are unreachable without a proxy — they just report unresponsive while reachable engines (e.g. Bing) still answer. To pin an engine set, edit `~/.dsh/searxng/settings.yml`, replace `use_default_settings: true` with an explicit `engines:` list (see the comments in `searxng-settings.yml`), then `docker restart dsh-searxng`.

**403 Forbidden from SearXNG**: the JSON format is not enabled — `search.formats` must include `json` (the settings `setup.command` writes already do).

**Swapping in a different search MCP**: the row in `searxng.cordis.yml` is the generic shape — `command: docker`, `args: [run, …, <image>]`. Any Docker image that speaks stdio MCP connects the same way (for example a search MCP you previously used inside another client); adjust `command`/`args`/`env`, and `serverName` picks the tool prefix.

## Uninstall

```sh
docker rm -f dsh-searxng                 # stop and remove the SearXNG container
# remove the mcp-searxng insert block from ~/.dsh/cordis.patch.yml and
# ~/Library/Application Support/Minke/dsh/cordis.patch.yml (tools disappear on hot reload)
docker rmi searxng/searxng:latest isokoliuk/mcp-searxng:latest   # optional: remove images
```
