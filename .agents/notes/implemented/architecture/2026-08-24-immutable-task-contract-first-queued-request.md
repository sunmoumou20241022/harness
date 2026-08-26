# Agent Note: Immutable task contract anchors the first queued request

Status: implemented

English | [中文](2026-08-24-immutable-task-contract-first-queued-request.zh.md)

## Problem

The runtime has one immutable identified `UserMessage`, but a session did not yet have a durable identity for the task that initiated its work. Deriving task identity from the current prompt, the first admitted `user/message`, or process-local agent state would make it change when a queued request is rejected, canceled, compacted, or resumed. A live inbox notification also cannot be allowed to choose the winner by listener order: another listener may synchronously enqueue a later message before a task-contract listener runs.

The missing boundary is deliberately smaller than a multi-agent scheduler. The single-principal runtime needs one stable correlation value that can cross inbox, session, request reconstruction, and external task consumers without copying request text or introducing another message identity.

## Decision

`@deepseek-ai/dsh-task-contract` records the earliest direct user request that enters a session's durable `agent/inbox/spliced` stream. The existing identified immutable `MessageId` remains the request identity. One `task/contract` event stores a generated `TaskContractId`, that `MessageId`, and the exact predecessor inbox-splice sequence. The contract is append-once and log-only: removal, claim, pre-step rejection, cancellation, and later admission do not rewrite it.

The capture listener scans the session event history for the earliest qualifying user-source message: the first user-source message in the earliest inbox splice by event sequence, with message-array order resolving multiple qualifying messages in that splice. It does not trust the notification's arrival order or the message supplied by the current callback. This makes a reentrant insertion deterministic: the durable event stream, not Cordis listener registration order, selects the task. Mounting the plugin over existing agents also scans the session's current event history and can complete a missing contract after a hot load.

When the `sessionProjections` seam is available, the root package registers a tolerant `task-contract` session projection for optional read consumers. Its separately published `./invariant` companion owns the strict replay fold: it validates the exact payload, accepts only one contract, requires the referenced predecessor splice and user-source message, and rejects any contract that points at a later direct request. Compositions that require fail-closed validation mount this companion; the projection is not treated as an authority that silently repairs a corrupt durable stream.

This package owns identity and correlation only. It does not create agents, delegate work, route capabilities, schedule rounds, or define a multi-agent control plane. It is the first single-principal runtime slice, not an orchestration protocol.

## Alternatives considered

**Bind the first admitted `user/message`.** This would make task identity track a successful model-visible turn, but rejection and cancellation would erase the session's original task and delayed or resumed work would need a second durable discovery rule. Rejected for this contract; an admitted-request identity can be added later as a distinct decision with distinct semantics.

**Use the live `agent/inbox/inserted` callback's message and sequence directly.** This is short and preserves the existing notification shape, but synchronous reentrancy lets another listener enqueue a later request before the callback executes. The durable log, not observer order, must own selection, so the callback only triggers a prefix scan.

**Keep task identity in process-local agent state.** This avoids a new event but loses identity across persistence, resume, fork, and external consumers, and makes the task depend on which runtime instance happens to be mounted. The session log is the authority.

**Build a multi-agent task graph or capability router here.** That would mix task identity with coordination, ownership, and scheduling before the single-principal boundary is stable. Those are separate future contracts; this package intentionally provides no control plane.

**Make the projection the validator and silently ignore malformed events.** A tolerant read view is useful for optional consumers, but swallowing malformed durable authority would hide corruption. Strict relationship checks remain in the package-owned invariant companion.

## Consequences

The first direct request can be correlated before it enters a model step, and its identity survives inbox removal, rejection, cancellation, replay, and process restart. Consumers can join a task to the exact immutable request message and its inbox admission without matching content.

The durable format gains `task/contract` and, when the session-projection seam is composed, the `task-contract` projection key. Deployments that mount the root package with that seam get a best-effort read view; fail-closed deployments must also mount `@deepseek-ai/dsh-task-contract/invariant`. A future change from queued-request semantics to admitted-request semantics must not silently alter this event; it requires a new contract or an explicit format decision.

The choice preserves one principal and leaves scheduling, delegation, skills, and capability routing to their existing seams. Related authority remains split deliberately across [event-sourced sessions](2026-06-11-event-sourced-sessions.md), [reconstructable requests](2026-07-05-reconstructable-requests.md), [unified message delivery](2026-07-22-unified-send-and-coalesced-user-messages.md), [context injection](2026-07-24-separate-context-injection-from-turn-execution.md), [identified immutable messages](2026-07-28-identified-immutable-message-values.md), and [claimed inbox lifecycle](2026-07-31-claimed-pre-step-inbox-lifecycle.md).
