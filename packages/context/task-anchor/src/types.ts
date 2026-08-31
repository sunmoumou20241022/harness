/**
 * Pure types of the task-anchor domain: the ONE home of the `task-anchor`
 * MessageSourceMap declaration. Goal facts fold through `dsh-goal`'s own
 * strict `foldGoal`; todo facts fold from the session core's `todo/write`
 * events — this package owns no session events of its own.
 *
 * @module @deepseek-ai/dsh-task-anchor/types
 */

/** Message source for task-anchor context injection. */
export interface TaskAnchorSource {
  readonly kind: 'task-anchor'
}

declare module '@deepseek-ai/dsh-llm' {
  interface MessageSourceMap {
    'task-anchor': TaskAnchorSource
  }
}

/** Deployment policy for the task-anchor plugin. */
export interface TaskAnchorConfig {
  /** Inject the anchor every N model steps. Default: 1 (every step). */
  readonly injectEverySteps?: number
  /** Maximum todo lines shown per status group before an overflow marker. Default: 6. */
  readonly maxTodoLines?: number
  /** Whether to append the drift reminder line. Default: true. */
  readonly reminder?: boolean
}

/**
 * The compact anchor payload rendered before each step: the folded goal
 * (when one is current) plus the latest todo list.
 */
export interface TaskAnchorSnapshot {
  /** Folded durable goal; absent when no goal is current. */
  readonly goal?: {
    readonly objective: string
    readonly phase: 'active' | 'paused' | 'blocked' | 'complete'
    readonly blockedReason?: string
    readonly roundsStarted: number
    readonly maxGoalRounds: number
  }
  /** Latest whole todo list; absent before the first write. */
  readonly todos?: readonly {
    readonly content: string
    readonly status: 'pending' | 'in_progress' | 'completed'
  }[]
}
