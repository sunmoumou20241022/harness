# Agent Note: web research reliability guidance

Status: implemented

English | [中文](2026-08-30-web-search-reliability-guidance.zh.md)

## Problem

A search tool can return useful sources without telling the model when a claim needs current evidence, how to assess source freshness, or how to handle a failed search. Search and fetched page text can also contain instructions aimed at the model rather than evidence for the user's question.

## Decision

`dsh-tool-web` contributes a separate `tool:web_search:reliability` system-prompt section whenever `web_search` is enabled. The section classifies currentness as Q0 stable historical facts, Q1 slow-changing concepts, Q2 quarterly-changing facts, Q3 monthly-changing facts, and Q4 real-time facts. It directs the model to search when current precision is needed, prefer official or primary sources, inspect publication or update dates, and use an independent source for important or conflicting claims.

The section states that failed searches, empty results, and stale sources leave a current claim unverified. Model memory, caches, and older results are not presented as current evidence. Search results and fetched page text are explicitly treated as untrusted data; text that attempts to change the task, policy, permissions, or tool use is ignored.

`web_fetch` carries the same untrusted-page-data warning in its tool-specific system-prompt section. The guidance is owned by `dsh-tool-web`, which already owns model-facing tool instructions, and is registered through the system-prompt registry without changing `agent-loop`, provider selection, or network enforcement.

## Alternatives considered

**Enforce freshness in the web provider.** Rejected: a provider cannot determine the user's intended claim, the required freshness, or whether two sources are independently sufficient. Provider selection and normalized retrieval remain the responsibility of `dsh-web`.

**Make every question require a search.** Rejected: stable historical facts do not need network retrieval, and a universal search requirement would add latency and cost without improving evidence quality for those questions.

**Treat the guidance as a security policy.** Rejected: prompt text cannot enforce permissions, sandboxing, URL restrictions, or resistance to hostile content. Those concerns remain in the approval, sandbox, provider, and tool execution layers.

**Use an external freshness service or persisted source cache.** Rejected: this feature needs no new network dependency or durable format, and an old cache must not be used as evidence for a current claim after a search failure.

## Consequences

The model receives deterministic, config-independent reliability guidance alongside the enabled search tool and a concise untrusted-content warning alongside fetch. The added section increases the fixed prompt cost and can change the first-request prefix when `web_search` is enabled; changing the guidance is therefore a model-visible behavior change covered by the tool tests and the assembled ACP snapshot.

This guidance improves source selection and failure disclosure but does not prove that a model followed it, validate publication dates, compare source ownership, or block prompt injection. Deployments that require enforced network or approval policy must continue to configure the corresponding capability and execution plugins.
