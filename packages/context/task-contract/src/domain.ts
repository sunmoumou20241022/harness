/** Durable task-contract event vocabulary. @module @deepseek-ai/dsh-task-contract/domain */

import type { TaskContract } from './types.ts'

/** Full immutable task contract recorded for the earliest direct user inbox admission. */
export interface TaskContractEventData {
  readonly kind: 'task/contract'
  readonly version: 1
  readonly task: TaskContract
}

declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** Immutable first-direct-user task identity with its exact earlier inbox-splice join. */
    'task/contract': TaskContractEventData
  }
}
