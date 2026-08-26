# @deepseek-ai/dsh-client-ui-task-surface

English | [中文](README.zh.md)

Task Surface renderer plugin, browser half: the keyed `dsh/task-surface` seat in the `tool.call.toolview` slot. Dispatch is metadata-driven, not name-driven — `ui-tool` routes any settled call whose durable result `meta` carries `kind: 'dsh/task-surface'` to this package, so a surface-producing tool needs no client counterpart here. The card decodes the presentation meta once per call with the domain parser (`decodeTaskSurfacePresentationMeta`) and renders the frozen normalized model: sections (stack or 2/3-column grid) over markdown/metrics/table/diff/notice blocks, then the declared field editors. A malformed or absent meta degrades to the localized unavailable row instead of dropping the call; the model is never refetched or re-derived, so replay stays stable. Markdown renders under the domain's untrusted-content policy (`alt-only` remote images, raw HTML omitted), enforced at this render site. The domain parser resolves through the platform seed table, so the bundle shares one instance with the web kernel.

Fields are draft-only UI state seeded from each field's declared initial value (toggles default to false). A required empty text field disables submit; submit normalizes the drafts (`normalizeTaskSurfaceValues`), renders them through `formatTaskSurfaceSubmission`, and posts the formatted text as one ordinary queued user message through the injected per-session verb (`session.prompt`). Acceptance switches the card to its submitted face and removes the editors; a declined call shows the failure inline and returns to the editable phase. The verb folds a missing session binding into the declined branch. Dismissal transport and surface-producing tools remain consumer-owned follow-up (see the implemented architecture note).

The `/client` exports are the plugin body (`apply`/`inject`) and the `TaskSurfaceCard` component with its props and injected verb types.

## Model Experience

Only through the submitted message: the formatted confirmation text enters the conversation as a queued user turn exactly like a typed message, and the producing agent answers it in its next step. Rendering the card, editing fields, and declining add nothing model-visible.

#### KV Cache effect

An accepted submission appends one user message to the history tail, extending the cache like any other queued prompt; edits that are never submitted have no cache effect.

## Known Limitations and Deferred Work

- **No host-side producers yet** — no shipped tool emits `dsh/task-surface` meta; the fixture turn and tests author samples by hand until consumer-owned tools land.
- **No dismissal channel** — the model-side `TaskSurfaceDismissalId` path has no client affordance; surfaces stay actionable for the session's lifetime.
