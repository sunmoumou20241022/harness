# Agent Note: Task Surface renders durably from result metadata

Status: implemented

English | [中文](2026-08-26-task-surface-web-renderer.zh.md)

## Problem

The [Task Surface package](2026-08-24-declarative-task-surface-durable-read-only.md) shipped a durable presentation vocabulary with no renderer: a web session carrying `dsh/task-surface` metadata fell back to the generic tool row, and nothing identified which client package should draw a result whose producing tool has an arbitrary name. The renderer also needs the domain parser, while client plugins must not value-import across packages outside the platform baseline, so bundling a private parser copy would fork validation policy.

## Decision

`@deepseek-ai/dsh-client-ui-task-surface` registers one keyed seat under `dsh/task-surface` in the `tool.call.toolview` slot. `ui-tool` dispatches on result metadata, not call name: a settled call whose `tool/result.data.meta` carries `kind: 'dsh/task-surface'` routes to the keyed card regardless of the producing tool's name, and calls without the metadata keep the documented generic fallback. Producing tools therefore need no reserved name and no client counterpart.

The card reads only the settled call's durable meta. It decodes once with `decodeTaskSurfacePresentationMeta`, renders the frozen normalized model, and shows a localized unavailable row when decoding fails. It never reads live session state, so replay and reconnect render identical content.

Submission reuses the domain normalizer and formatter and posts the formatted text as one ordinary queued user message through the injected per-session verb. No new event vocabulary is introduced: the submitted confirmation enters the log exactly like typed input, keeping model-visible content reconstructable from the session log. Field drafts stay ephemeral UI state and are never logged. Registration is fiber-owned; disposing the fiber removes the seat and dictionaries.

The renderer imports `@deepseek-ai/dsh-task-surface/client` through the platform seed table rather than external declarations, so the bundle resolves the same parser instance as the kernel host projection. This follows the established pattern of static-linked clients whose import word also appears in the seed table, as the slots and primitives clients do.

## Alternatives considered

**Dispatch by reserved call name.** Producers would couple to a naming convention, and the generic fallback could no longer distinguish an unknown tool from a surface tool; a metadata key needs no producer coordination and survives tool renames.

**Bundle a private parser copy in the renderer.** Two parser instances could diverge after a policy update and duplicate code in every dynamic bundle. The seed table keeps one authoritative instance.

**Render the card inside `ui-tool`.** Folding declarative presentation into the generic row renderer would make the surface renderer impossible to load or unload independently and grow `ui-tool` for consumers that never show surfaces.

**Persist field drafts or submitted state in the session.** The durable authorities are the tool result and the submitted user message; persisting drafts would copy ephemeral UI state into derived data with no replay benefit.

## Consequences

The web bundle gains the `task-surface` host projection row and the `ui-task-surface` renderer row, and the platform seed table grows by one entry; compositions that do not load the web app are unaffected. The browser card submits the formatted confirmation as one ordinary queued user message; dismissal transport, API proxy methods, surface-producing tools, and Dock integration remain consumer-owned follow-up. Until such tools ship, the fixture turn and tests author sample metadata by hand.
