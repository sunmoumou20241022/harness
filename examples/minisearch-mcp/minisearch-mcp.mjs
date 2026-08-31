#!/usr/bin/env node
// minisearch-mcp: a dependency-light stdio MCP server that exposes a local
// felladrin/MiniSearch instance (https://github.com/felladrin/MiniSearch) to
// DSH. MiniSearch ships no MCP endpoint of its own, so this adapter speaks
// MiniSearch's HTTP API and re-publishes it as two MCP tools:
//
//   web_search(query, limit?)  -> GET /search/text?q=…&limit=…&token=…
//   read_pages(query, urls[])  -> GET /page-content?q=…&url=…&token=…
//
// MiniSearch's endpoints are token-gated: /api/config hands out a raw search
// token, clients must present argon2id(raw token) with the shared parameters
// (m=512, t=16, p=1, hashLength=32) as an encoded hash, and the server
// verifies it (plus a 10-requests-per-10s rate limit per IP). The adapter
// performs that handshake once, caches the encoded hash, and re-keys from
// /api/config when the instance rotates its token.
//
// Protocol note: MCP over stdio is newline-delimited JSON-RPC 2.0. Only
// tool methods are implemented; anything else with an id answers
// method-not-found, notifications are dropped, and stdout carries nothing
// but protocol frames (all diagnostics go to stderr).
//
// Runtime: plain `node` (>=18). Single dependency: hash-wasm (pure wasm,
// no native build step), resolved from this directory's node_modules.

import { randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline'
import { argon2id } from 'hash-wasm'

// ---- Configuration (env; DSH passes config.env through after scrubbing) ----

/** Base URL of the MiniSearch instance. Default: the docker default port. */
const BASE_URL = (process.env.MINISEARCH_URL ?? 'http://localhost:7860').replace(/\/+$/, '')

/** IPv4 fallback for the same host, used when `localhost` resolves to ::1 and
 *  nothing answers there (Node's fetch prefers IPv6 on some stacks). */
const BASE_URL_FALLBACK = BASE_URL.replace('//localhost:', '//127.0.0.1:')

/** Per-HTTP-call timeout. Kept under DSH's toolCallTimeoutMs so the adapter's
 *  own error message wins over a generic client timeout. */
const HTTP_TIMEOUT_MS = Number(process.env.MINISEARCH_TIMEOUT_MS ?? 25_000)

/** Wait before a single retry when the instance answers 429 (rate limited). */
const RATE_LIMIT_RETRY_MS = Number(process.env.MINISEARCH_RATE_LIMIT_RETRY_MS ?? 1_500)

/** argon2id parameters from MiniSearch's shared/argon2Parameters.ts — the
 *  server refuses hashes encoded with any other parameter block. */
const ARGON2 = { parallelism: 1, iterations: 16, memorySize: 512, hashLength: 32 }

const SERVER_INFO = { name: 'minisearch-mcp', version: '1.0.0' }

// ---- MiniSearch HTTP client ----

/** Encoded argon2id hash of the instance's current search token, or null if
 *  not yet fetched. Re-fetched on demand after the instance rejects it. */
let cachedTokenHash = null

/** One HTTP GET returning parsed JSON, or throwing a descriptive Error.
 *  Network-level failures on a `localhost` base URL are retried once against
 *  127.0.0.1 before giving up. */
async function getJson(path, { timeoutMs = HTTP_TIMEOUT_MS } = {}) {
  const bases = BASE_URL === BASE_URL_FALLBACK ? [BASE_URL] : [BASE_URL, BASE_URL_FALLBACK]
  let lastError = null
  for (const base of bases) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(`${base}${path}`, {
        signal: controller.signal,
        headers: { accept: 'application/json' },
      })
      const bodyText = await response.text()
      let body = null
      try {
        body = bodyText === '' ? null : JSON.parse(bodyText)
      } catch {
        // Non-JSON body: surface it raw so the failure is diagnosable.
        body = bodyText
      }
      return { status: response.status, ok: response.ok, body }
    } catch (error) {
      if (error?.name === 'AbortError') {
        throw new Error(`MiniSearch request timed out after ${timeoutMs}ms: GET ${path}`)
      }
      lastError = error
      // Only network-level failures fall through to the next base URL.
    } finally {
      clearTimeout(timer)
    }
  }
  throw new Error(`Cannot reach MiniSearch at ${BASE_URL} (${lastError?.message}). Is the container running?`)
}

/** Fetch the raw search token from /api/config and return its encoded hash. */
async function acquireTokenHash() {
  const { ok, status, body } = await getJson('/api/config')
  if (!ok || !body || typeof body.searchToken !== 'string') {
    throw new Error(
      `${BASE_URL}/api/config did not return a search token (HTTP ${status}). `
      + 'If this is not a felladrin/MiniSearch instance, check MINISEARCH_URL.',
    )
  }
  // Any salt works: the server re-derives the hash from its token and the
  // parameters embedded in the encoded string.
  return argon2id({
    password: body.searchToken,
    salt: randomBytes(16),
    parallelism: ARGON2.parallelism,
    iterations: ARGON2.iterations,
    memorySize: ARGON2.memorySize,
    hashLength: ARGON2.hashLength,
    outputType: 'encoded',
  })
}

/**
 * GET a token-gated path, retrying once with a fresh token when the instance
 * answers 400/401 (token rotated since the last /api/config read) and once
 * after a short wait on 429 (shared 10 req / 10 s rate limit).
 * @returns {Array|Object} parsed JSON body
 */
async function tokenedGet(path) {
  let tokenHash = cachedTokenHash ?? (cachedTokenHash = await acquireTokenHash())
  for (let attempt = 0; attempt < 3; attempt++) {
    const { status, ok, body } = await getJson(`${path}${path.includes('?') ? '&' : '?'}token=${encodeURIComponent(tokenHash)}`)
    if (ok) return body
    if (status === 400 || status === 401) {
      // Stale or rejected hash: re-key from /api/config exactly once.
      if (attempt === 0) {
        tokenHash = cachedTokenHash = await acquireTokenHash()
        continue
      }
      throw new Error(`MiniSearch rejected the search token (HTTP ${status}).`)
    }
    if (status === 429 && attempt < 2) {
      await new Promise(resolve => setTimeout(resolve, RATE_LIMIT_RETRY_MS))
      continue
    }
    const detail = body?.error ?? JSON.stringify(body)
    throw new Error(`MiniSearch answered HTTP ${status}: ${detail}`)
  }
  throw new Error('MiniSearch kept refusing the request after retries.')
}

/** GET /search/text — returns [[title, snippet, url], …] ranked by the server. */
async function searchText(query, limit) {
  const rows = await tokenedGet(`/search/text?q=${encodeURIComponent(query)}&limit=${limit}`)
  if (!Array.isArray(rows)) throw new Error('MiniSearch /search/text returned a non-array response.')
  return rows.map(([title, snippet, url], index) => ({
    index: index + 1,
    title: String(title ?? '').trim(),
    snippet: String(snippet ?? '').trim(),
    url: String(url ?? '').trim(),
  })).filter(row => row.url !== '' || row.title !== '')
}

/** GET /page-content — returns { [url]: relevantPassages } for ≤6 URLs. */
async function readPages(query, urls) {
  const queryParam = `q=${encodeURIComponent(query)}`
  const urlParams = urls.map(u => `url=${encodeURIComponent(u)}`).join('&')
  const body = await tokenedGet(`/page-content?${queryParam}&${urlParams}`)
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new Error('MiniSearch /page-content returned an unexpected response shape.')
  }
  return body
}

// ---- Result rendering (model-facing text) ----

/** Render search rows as compact markdown the model can cite. */
function renderSearchResults(query, rows) {
  if (rows.length === 0) return `No results for "${query}" (MiniSearch).`
  const lines = [`Found ${rows.length} result${rows.length === 1 ? '' : 's'} for "${query}" (via MiniSearch):`]
  for (const row of rows) {
    lines.push('')
    lines.push(`${row.index}. ${row.title === '' ? '(untitled)' : row.title}`)
    lines.push(`   ${row.url}`)
    if (row.snippet !== '') lines.push(`   ${row.snippet}`)
  }
  return lines.join('\n')
}

/** Render page passages with per-URL headers. */
function renderPageContents(pages) {
  const entries = Object.entries(pages)
  if (entries.length === 0) return 'No page content was extracted (pages unreachable or empty).'
  const parts = []
  for (const [url, content] of entries) {
    parts.push(`## ${url}\n\n${String(content).trim()}`)
  }
  return parts.join('\n\n---\n\n')
}

// ---- Tool definitions ----

const TOOLS = [
  {
    name: 'web_search',
    description:
      'Search the web via the local MiniSearch metasearch instance (aggregates multiple engines, results reranked). '
      + 'Returns ranked results with title, URL, and a snippet.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: 'Search query (max 2000 chars).' },
        limit: { type: 'integer', minimum: 1, maximum: 30, description: 'Max results to return (default 10, server caps at 30).' },
      },
      required: ['query'],
    },
  },
  {
    name: 'read_pages',
    description:
      'Read the content of 1-6 URLs through the local MiniSearch instance and extract the passages most relevant '
      + 'to a query. Use after web_search to ground answers in the actual pages.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: {
        query: { type: 'string', description: 'What to look for in the pages; passages are ranked against it.' },
        urls: {
          type: 'array',
          minItems: 1,
          maxItems: 6,
          items: { type: 'string', format: 'uri' },
          description: 'HTTP(S) URLs to read (max 6).',
        },
      },
      required: ['query', 'urls'],
    },
  },
]

/** Validate and execute one tools/call; returns the response result object. */
async function callTool(name, args) {
  if (name === 'web_search') {
    const query = typeof args?.query === 'string' ? args.query.trim() : ''
    if (query === '') throw new Error('web_search: "query" must be a non-empty string.')
    if (query.length > 2000) throw new Error('web_search: "query" must not exceed 2000 characters.')
    const limit = args?.limit === undefined ? 10 : args.limit
    if (!Number.isInteger(limit) || limit < 1 || limit > 30) {
      throw new Error('web_search: "limit" must be an integer between 1 and 30.')
    }
    const rows = await searchText(query, limit)
    return { content: [{ type: 'text', text: renderSearchResults(query, rows) }] }
  }
  if (name === 'read_pages') {
    const query = typeof args?.query === 'string' ? args.query.trim() : ''
    if (query === '') throw new Error('read_pages: "query" must be a non-empty string.')
    const urls = Array.isArray(args?.urls) ? args.urls : []
    if (urls.length < 1 || urls.length > 6) throw new Error('read_pages: "urls" must contain 1 to 6 URLs.')
    for (const url of urls) {
      if (typeof url !== 'string' || !/^https?:\/\//.test(url)) {
        throw new Error(`read_pages: not an HTTP(S) URL: ${JSON.stringify(url)}`)
      }
    }
    const pages = await readPages(query, [...new Set(urls)])
    return { content: [{ type: 'text', text: renderPageContents(pages) }] }
  }
  throw new Error(`Unknown tool: ${name}`)
}

// ---- JSON-RPC / MCP dispatch ----

/** Protocol version to answer with: echo the client's, else this default. */
const DEFAULT_PROTOCOL_VERSION = '2025-06-18'

/** Send one JSON-RPC message as a single stdout line. */
function write(message) {
  process.stdout.write(`${JSON.stringify(message)}\n`)
}

/** Answer a request (has id) with a result. */
function replyResult(id, result) {
  write({ jsonrpc: '2.0', id, result })
}

/** Answer a request (has id) with an error. */
function replyError(id, code, message) {
  write({ jsonrpc: '2.0', id, error: { code, message } })
}

/** Handle one parsed message. Notifications (no id) are silently dropped. */
async function handleMessage(message) {
  if (message === null || typeof message !== 'object' || message.jsonrpc !== '2.0') return
  const { id, method, params } = message
  const isRequest = id !== undefined && id !== null

  if (method === 'initialize') {
    if (!isRequest) return
    replyResult(id, {
      protocolVersion: typeof params?.protocolVersion === 'string' ? params.protocolVersion : DEFAULT_PROTOCOL_VERSION,
      capabilities: { tools: {} },
      serverInfo: SERVER_INFO,
    })
    return
  }
  if (method === 'ping') {
    if (!isRequest) return
    replyResult(id, {})
    return
  }
  if (method === 'tools/list') {
    if (!isRequest) return
    replyResult(id, { tools: TOOLS })
    return
  }
  if (method === 'tools/call') {
    if (!isRequest) return
    const name = params?.name
    try {
      const result = await callTool(name, params?.arguments ?? {})
      replyResult(id, result)
    } catch (error) {
      // Tool execution failure: protocol-level success, tool-level error,
      // so the model sees and can react to the message.
      replyResult(id, {
        content: [{ type: 'text', text: `minisearch-mcp: ${error.message}` }],
        isError: true,
      })
    }
    return
  }
  // notifications/initialized, notifications/cancelled, unknown methods.
  if (isRequest) replyError(id, -32601, `Method not found: ${String(method)}`)
}

/** main: wire stdin lines to the dispatcher. */
function serve() {
  const readline = createInterface({ input: process.stdin })
  readline.on('line', line => {
    const text = line.trim()
    if (text === '') return
    let message = null
    try {
      message = JSON.parse(text)
    } catch {
      process.stderr.write(`minisearch-mcp: dropping malformed stdin line\n`)
      return
    }
    handleMessage(message).catch(error => {
      process.stderr.write(`minisearch-mcp: unhandled error: ${error.stack}\n`)
    })
  })
  readline.on('close', () => process.exit(0))
}

/** --self-test [query]: exercise the whole chain against the real instance. */
async function selfTest(query) {
  const q = query ?? 'deepseek'
  process.stdout.write(`MiniSearch self-test against ${BASE_URL}\n`)
  try {
    const { ok, status, body } = await getJson('/status')
    if (ok) process.stdout.write(`status: ${JSON.stringify(body)}\n`)
    else process.stdout.write(`status: (endpoint answered HTTP ${status}, continuing)\n`)
  } catch (error) {
    process.stdout.write(`status: (not reachable: ${error.message}, continuing)\n`)
  }
  const rows = await searchText(q, 5)
  process.stdout.write(`\ntop ${rows.length} results for "${q}":\n`)
  for (const row of rows) {
    process.stdout.write(`  ${row.index}. ${row.title}\n     ${row.url}\n`)
  }
  if (rows.length > 0) {
    process.stdout.write('\nreading first result page…\n')
    const pages = await readPages(q, [rows[0].url])
    const first = Object.values(pages)[0] ?? '(no content)'
    process.stdout.write(`passages: ${String(first).slice(0, 300)}…\n`)
  }
  process.stdout.write('\nSELF-TEST PASSED ✔\n')
}

// ---- Entry point ----

const args = process.argv.slice(2)
if (args.includes('--self-test')) {
  const queryIndex = args.findIndex(a => a !== '--self-test')
  selfTest(queryIndex === -1 ? undefined : args[queryIndex])
    .then(() => process.exit(0))
    .catch(error => {
      process.stderr.write(`SELF-TEST FAILED: ${error.message}\n`)
      process.exit(1)
    })
} else if (args.length > 0 && args[0] !== '--help') {
  process.stderr.write(`usage: node minisearch-mcp.mjs [--self-test [query]]\nenv:  MINISEARCH_URL (default http://localhost:7860)\n`)
  process.exit(2)
} else if (args.includes('--help')) {
  process.stdout.write(`minisearch-mcp — stdio MCP adapter for a local felladrin/MiniSearch instance.\n\nusage: node minisearch-mcp.mjs [--self-test [query]]\nenv:  MINISEARCH_URL (default http://localhost:7860)\n      MINISEARCH_TIMEOUT_MS (default 25000)\n`)
} else {
  serve()
}
