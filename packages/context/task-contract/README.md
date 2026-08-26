# @deepseek-ai/dsh-task-contract

English | [中文](README.zh.md)

Immutable identity for the earliest direct user request queued in one session. The package records the request's existing `MessageId` together with the exact preceding `agent/inbox/spliced` sequence and exposes a read view when the session-projection seam is composed.

## Composition

```yaml
- id: task-contract
  name: '@deepseek-ai/dsh-task-contract'
```

The package requires `agents` and registers its optional read projection when `sessionProjections` is composed. It is included by the base bundle. Its `./client` and `./types` outlets contain only the immutable vocabulary; host runtimes import the root entrypoint.

## Contract

A user-source message entering either inbox target is the task candidate. The first qualifying message in durable session sequence order wins, even if another inbox listener re-enters and queues a later message before this package's live notification runs. The package appends one `task/contract` event containing a generated `TaskContractId`, the existing request `MessageId`, and the predecessor splice sequence. Removing, rejecting, claiming, or later admitting that message does not rewrite the contract: the contract identifies the session's first queued direct request, not a successful model turn.

When the session-projection seam is composed, the package registers a tolerant read view for optional consumers. The separately published `./invariant` companion folds the complete event stream strictly and rejects malformed payloads, duplicate contracts, missing predecessor splices, non-user references, and contracts that point at any request other than the earliest direct user inbox admission.

## Model Experience

### Task identity

#### What the model sees

The `task/contract` event is not injected into prompts. Model-visible request content remains the immutable `UserMessage` and the other context producers' messages.

#### Token effect

The log-only contract event adds no model tokens.

#### KV Cache effect

The contract does not change request content or cache reuse.

## Known Limitations and Deferred Work

- **One session, one principal** — this package does not create agents, delegate work, route capabilities, or implement a multi-agent control plane.
- **Queued, not admitted** — the contract intentionally preserves the first direct request before pre-step rejection or cancellation; a future admitted-request identity would be a separate contract.
- **Diagnostics companion** — strict relationship rejection is provided by `./invariant`; compositions that require fail-closed durable validation must mount that companion.
