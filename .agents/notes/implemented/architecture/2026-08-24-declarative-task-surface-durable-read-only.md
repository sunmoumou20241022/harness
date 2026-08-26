# Agent Note: Declarative Task Surface stays durable, bounded, and read-only

Status: implemented

English | [中文](2026-08-24-declarative-task-surface-durable-read-only.zh.md)

## Problem

Tools need a bounded way to describe a structured task surface to a browser consumer without making the session log depend on a UI implementation. An ephemeral renderer would disappear across replay and reconnect, while putting a full mutable UI state into a projection would duplicate durable data and make the projection an authority. The content is assistant-controlled, so unrestricted Markdown, raw HTML, embedded media, and automatic link behavior would also give a tool result an unnecessary rendering attack surface.

The runtime also needs to identify which surface is currently active. A later tool result must not silently replace an existing surface, and an ordinary user message must be able to bypass a surface even when no UI-specific dismissal transport is installed.

## Decision

`@deepseek-ai/dsh-task-surface` owns a browser-safe, versioned Task Surface model and parser. The parser rejects unknown keys, unsupported versions, duplicate identifiers, invalid table rows, non-HTTP(S) Markdown targets, undeclared field values, and values outside the package's byte and item limits. Successful normalization detaches and recursively freezes the model and submission values. The default normalized limits are 64 KiB per model, 64 blocks, 32 fields, 200 table rows, and 32 KiB per submission; consumers may choose smaller limits at the parser boundary.

A tool result carries the complete normalized presentation model in `tool/result.data.meta` under `kind: 'dsh/task-surface'` and `version: 1`. The `task-surface` session projection stores only the active occurrence's `callId` and branded `surfaceId`, so reconnect and read consumers can identify the current surface without copying the model into derived state. The projection opens on the first valid Task Surface result, preserves its state for unrelated events, closes on ordinary `user/message`, and closes on a matching `task-surface/dismissed` event.

The normal projection is tolerant: malformed metadata and mismatched dismissal data leave the previous state unchanged. The package-owned `./invariant` companion performs the strict replay fold and rejects a second active opening or a dismissal for another surface. This separates a safe optional read view from fail-closed validation of the authoritative event stream. Registration is fiber-owned, so unloading the plugin removes the projection unit.

Task Surface Markdown is treated as untrusted assistant content. Renderers omit raw HTML and embedded media, render remote images as alt text only, disable automatic link previews, and require explicit user activation for absolute `http:` and `https:` links. The package provides the policy and URL checks; a renderer remains responsible for applying the policy.

The initial release was read-only; complete bundle registration and the web renderer have since shipped in [the renderer note](2026-08-26-task-surface-web-renderer.md), whose card submits the formatted confirmation as one ordinary queued user message. Dismissal transport, API proxy methods, tool implementations, and Dock integration remain consumer-owned follow-up work. The package describes a presentation and correlation seam; it does not create tasks, schedule agents, or provide a multi-agent control plane.

## Alternatives considered

**Keep the surface only in an ephemeral UI service.** This would avoid durable metadata but lose the surface across replay, reconnect, and process restart. The tool result is the durable authority, with the projection deriving only the active identity.

**Copy the complete model into the session projection.** This would make read consumers convenient but duplicate the event payload, increase derived-state size, and create two places that could disagree. The projection stores only `callId` and `surfaceId`.

**Make the tolerant projection the validator.** Silently dropping malformed or mismatched events is appropriate for an optional read view but would hide corruption in the durable stream. Strict lifecycle checks belong in the package-owned invariant companion.

**Allow general Markdown and browser HTML behavior.** This would make renderers responsible for a much larger assistant-content attack surface and would allow link or media behavior that the task-surface contract does not need. The fixed policy keeps rendering deliberately narrow.

**Ship submission, transport, and Dock integration in this package.** That would couple the declarative model to particular consumers before their contracts exist and turn a presentation seam into an orchestration surface. Those consumers can add their own durable events and lifecycle decisions later.

## Consequences

A replayed or reconnected session can identify the one active surface from durable tool metadata without reconstructing UI state in the projection. Strict replay has a single-active-occurrence invariant, while ordinary user input remains a universal bypass and consumers may add an explicit dismissal event.

The package adds the `dsh/task-surface` presentation metadata vocabulary, the `task-surface/dismissed` event vocabulary, and the `task-surface` projection key. Deployments that require fail-closed lifecycle validation must load `@deepseek-ai/dsh-task-surface/invariant` in addition to the root plugin. A renderer that does not apply `TASK_SURFACE_MARKDOWN_POLICY` is outside the package's security guarantee.

The model remains tool-result content rather than hidden prompt text: the package does not inject instructions, generate a separate model context, or change the model's token or KV-cache inputs beyond the durable result that a host already chooses to expose. Future mutable submission or transport behavior must extend the event contract explicitly rather than changing this read-only package into a control plane.

The durable and identity authorities remain deliberately split across [event-sourced sessions](2026-06-11-event-sourced-sessions.md), [identified immutable messages](2026-07-28-identified-immutable-message-values.md), [reconstructable requests](2026-07-05-reconstructable-requests.md), and the [claimed inbox lifecycle](2026-07-31-claimed-pre-step-inbox-lifecycle.md).
