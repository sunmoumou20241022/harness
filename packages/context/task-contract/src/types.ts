/**
 * Client-safe immutable task-contract vocabulary.
 * @module @deepseek-ai/dsh-task-contract/types
 */

import type { Branded } from '@deepseek-ai/dsh-brand'
import type { MessageId } from '@deepseek-ai/dsh-llm'

/** Opaque identity of the one task contract admitted in a session. */
export type TaskContractId = Branded<'TaskContractId'>

/**
 * Immutable durable identity of the earliest direct user request queued in a session.
 * The request text remains in the referenced immutable inbox message.
 */
export interface TaskContract {
  /** Opaque task-contract identity. */
  readonly id: TaskContractId
  /** Message identity in the linked `agent/inbox/spliced` event. */
  readonly requestMessageId: MessageId
  /** Sequence of the preceding inbox splice that inserted the direct request. */
  readonly inboxEventSeq: number
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** The earliest queued direct-user task contract, or null before one exists. */
    'task-contract': TaskContract | null
  }
}
