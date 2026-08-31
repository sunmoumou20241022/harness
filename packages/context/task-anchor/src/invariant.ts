/** Package-owned task-anchor context invariants. @module @deepseek-ai/dsh-task-anchor/invariant */

import type { Context } from '@deepseek-ai/cordis'
import type { InvariantInstaller } from '@deepseek-ai/dsh-invariants'
import type { TaskAnchorSnapshot } from './types.ts'

const PACKAGE_NAME = '@deepseek-ai/dsh-task-anchor'

/** Maximum objective length kept verbatim; longer lines are rejected. */
const MAX_OBJECTIVE_LENGTH = 500

/** Maximum single todo line length. */
const MAX_TODO_LENGTH = 200

/**
 * Assert that one anchor snapshot is well-formed.
 * @param snapshot - candidate snapshot.
 * @throws when the goal objective or any todo content is empty or oversized.
 */
export function assertTaskAnchorSnapshot(snapshot: TaskAnchorSnapshot): void {
  const goal = snapshot.goal
  if (goal !== undefined) {
    if (goal.objective.trim().length === 0) throw new Error('task anchor: goal objective must be non-empty')
    if (goal.objective.length > MAX_OBJECTIVE_LENGTH) {
      throw new Error(`task anchor: goal objective exceeds ${String(MAX_OBJECTIVE_LENGTH)} chars`)
    }
    if (!Number.isSafeInteger(goal.roundsStarted) || goal.roundsStarted < 0) {
      throw new Error('task anchor: goal.roundsStarted must be a non-negative integer')
    }
    if (!Number.isSafeInteger(goal.maxGoalRounds) || goal.maxGoalRounds < 1) {
      throw new Error('task anchor: goal.maxGoalRounds must be a positive integer')
    }
  }
  for (const todo of snapshot.todos ?? []) {
    if (todo.content.trim().length === 0) throw new Error('task anchor: todo content must be non-empty')
    if (todo.content.length > MAX_TODO_LENGTH) {
      throw new Error(`task anchor: todo content exceeds ${String(MAX_TODO_LENGTH)} chars`)
    }
  }
}

/**
 * Assert that a rendered anchor text is presentable.
 * @param text - rendered anchor text.
 * @throws when the text is empty, untrimmed, or missing its header.
 */
export function assertAnchorText(text: string): void {
  if (text.trim().length === 0) throw new Error('task anchor: rendered text must be non-empty')
  if (text !== text.trim()) throw new Error('task anchor: rendered text must be trimmed')
  if (!text.startsWith('[Task Anchor]')) {
    throw new Error('task anchor: rendered text must start with the [Task Anchor] header')
  }
}

/** Cordis companion plugin name. */
export const name = 'task-anchor-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/**
 * No runtime invariant: task-anchor owns no event type or shared projection. Its
 * model-visible message is derived from the authoritative goal and todo streams,
 * validated before inbox admission, and reconstructed by session replay.
 */
const install: InvariantInstaller = () => {}

/**
 * Register this package's invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
