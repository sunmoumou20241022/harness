# @deepseek-ai/dsh-task-anchor

English | [中文](README.zh.md)

A step-boundary anti-drift context producer. It folds the authoritative `goal/change` and `todo/write` event streams, then periodically injects one compact `[Task Anchor]` user message containing the current objective and unfinished work. The previous unconsumed anchor is replaced, so repeated steps do not accumulate stale copies. The package is mounted by the `standard`, `code`, and `cordis` agent presets.

## Composition

```yaml
- id: task-anchor
  name: '@deepseek-ai/dsh-task-anchor'
  config:
    injectEverySteps: 1
    maxTodoLines: 6
    reminder: true
```

The plugin registers an `agent/pre-step` listener and requires the `agents`, `goal`, `llm`, and `session` capabilities supplied by the normal agent composition. It owns the `task-anchor` message source but no session event or projection. Mount `./invariant` when the host's invariant registry requires a companion for this package; its installer registers the package ownership and validates the pure anchor helpers, while the durable goal and todo relationships remain owned by their source packages.

`injectEverySteps` must be at least 1 and controls the process-local cadence per agent. `maxTodoLines` caps the visible active and pending items independently, adding an overflow marker for each group. `reminder` controls the final instruction that asks the model to check the objective before acting. The default injects on every accepted model step, shows six lines per group, and includes the reminder.

## Folded task state

The goal is folded by `dsh-goal`'s `foldGoal`, so its revision, phase, blocked reason, and round counters retain the goal package's durable semantics. Todos are whole-list replacements: the latest well-formed `todo/write` payload wins. A malformed goal or todo payload is not silently interpreted as empty state; the pre-step listener logs a warning and skips only that anchor injection.

The anchor is quiet when there is no current goal and no unfinished todo, when a new active goal has no open todo and has not started a round, or when a completed goal has no unfinished work. An active, paused, or blocked goal is rendered with its objective and round count. Open todos remain visible even after a goal completes or is cleared. Active todos appear under `Now`; pending todos appear under `Next`; completed items contribute to the summary counts but are not repeated as lines.

## Injection semantics

The listener delegates to the downstream pre-step chain first. It does not inject for a rejected decision or an aborted signal. For an accepted step on the configured cadence, it removes pending `task-anchor` messages from the next-step inbox and prepends one fresh sourced `UserMessage`. If no snapshot is worth anchoring, the pending stale anchors are still removed and no replacement is added.

The step counter is process-local and held per `Agent`; it is not a durable progress counter. Goal and todo facts are durable, so a newly created process can reconstruct the next anchor from session replay, but cadence begins again for that in-memory agent instance.

## Public vocabulary

The root module exports `TaskAnchorConfig`, `TaskAnchorSnapshot`, `TaskAnchorSource`, `deriveAnchorSnapshot`, `foldTodos`, `renderAnchorText`, `TASK_ANCHOR_HEADER`, `TASK_ANCHOR_DEFAULTS`, `assertTaskAnchorSnapshot`, and `assertAnchorText`. The `./types` outlet contains the `task-anchor` message-source declaration and pure types. The package does not append an event for an injected message: the existing agent inbox and session recording path owns reconstruction of model-visible user messages.

## Model Experience

### Objective and todo reminder

#### What the model sees

On an injected step, the model sees a sourced user message like this. Paused and blocked goals carry a phase suffix; blocked goals include the recorded reason. The renderer limits each `Now` and `Next` group separately and marks omitted items as `(+N more)`. The message is a reminder built from durable state, not a replacement for the current user request or the goal/todo tools.

##### Rendered anchor

```markdown
[Task Anchor]
Objective: Build the login flow (round 3/50)
Todos: 1 done, 1 active, 2 pending
Now:
  - Fix token refresh
Next:
  - Add e2e tests
  - Update docs
Before acting, confirm the step serves the objective or a pending item above; if not, re-read the objective.
```

#### Token effect

Each due accepted step adds one compact user message to the model-visible history. The previous pending anchor is removed before a replacement is queued, but an admitted anchor remains in history until compaction shadows it. Increasing `injectEverySteps` reduces additions at the cost of less frequent objective refresh. The line cap bounds todo detail, while objective and status counters remain present when a goal is active.

#### KV Cache effect

An anchor is prepended to the next-step inbox after downstream preparation has accepted the step. It becomes newly visible context for that request and does not rewrite the preceding durable prefix. Replacing an unconsumed anchor avoids extending the request with stale duplicate reminders; admitted anchors still change the subsequent prefix until compaction.

## Known Limitations and Deferred Work

- **Process-local cadence** — the injection counter is kept per in-memory agent and is not restored from a resumed session; only the folded goal and todo state are durable.
- **Reminder, not enforcement** — the message encourages objective alignment but cannot enforce which tool or action the model chooses; goal and todo packages own their state transitions.
- **One current todo list** — `todo/write` is interpreted as a complete replacement, and this package does not merge independent todo writers or preserve completed history in the anchor.
- **Bounded presentation** — long objective or todo text is rejected by the anchor invariant, and each status group is truncated to the configured line cap rather than summarized semantically.
- **No event companion** — task-anchor has no package-owned event relationship to fold; strict durable validation of goal and todo streams remains the responsibility of `dsh-goal` and `dsh-todo` companions.
- **Malformed state is fail-soft** — a malformed authoritative fold causes a warning and skips the context addition for that step, so anti-drift support does not stop the agent loop.
