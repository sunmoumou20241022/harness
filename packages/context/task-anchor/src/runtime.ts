/**
 * Pure runtime of the task-anchor domain: the todo fold (last-write-wins over
 * `todo/write` events), the goal fold adapter (delegating to `dsh-goal`'s
 * strict `foldGoal`), the injection-worthiness gate, and the compact anchor
 * renderer. No cordis, no IO — everything here is directly testable.
 *
 * @module @deepseek-ai/dsh-task-anchor/runtime
 */

import { foldGoal } from '@deepseek-ai/dsh-goal'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type { TaskAnchorConfig, TaskAnchorSnapshot } from './types.ts'

/** Header every anchor text starts with (asserted by the invariant). */
export const TASK_ANCHOR_HEADER = '[Task Anchor]'

/** Default policy values; the plugin resolves config over these. */
export const TASK_ANCHOR_DEFAULTS: Readonly<Required<TaskAnchorConfig>> = {
  injectEverySteps: 1,
  maxTodoLines: 6,
  reminder: true,
}

/** Narrow todo shape read from `todo/write` events. */
interface TodoWireItem {
  readonly content: unknown
  readonly status: unknown
}

/** The latest todo list shape (alias for indexed access readability). */
type TodoList = TaskAnchorSnapshot['todos']

/**
 * Fold the latest todo list from a session event log.
 * The whole list is replaced on every write; the last write wins.
 * @param events - session events in sequence order.
 * @returns the latest list, or `undefined` before any write.
 * @throws when a `todo/write` payload is not a well-formed list.
 */
export function foldTodos(events: readonly SessionEvent[]): TodoList | undefined {
  let latest: TodoList | undefined
  for (const event of events) {
    if (event.type !== 'todo/write') continue
    const wire = event.data as { todos?: unknown }
    if (!Array.isArray(wire.todos)) throw new Error('task anchor: todo/write payload must carry a todos array')
    latest = wire.todos.map((item: TodoWireItem) => {
      if (typeof item.content !== 'string' || typeof item.status !== 'string') {
        throw new Error('task anchor: todo item must have string content and status')
      }
      if (item.status !== 'pending' && item.status !== 'in_progress' && item.status !== 'completed') {
        throw new Error(`task anchor: unknown todo status ${item.status}`)
      }
      return { content: item.content, status: item.status }
    })
  }
  return latest
}

/**
 * Derive the anchor snapshot from a session log and decide whether an anchor
 * is worth injecting at all. Quiet cases return `undefined`: no current goal
 * AND no unfinished todo (nothing to anchor to), or a completed goal with a
 * fully completed list (nothing left to protect).
 * @param events - session events in sequence order.
 * @returns the snapshot to render, or `undefined` when injection adds noise.
 * @throws when the goal or todo fold encounters a malformed payload.
 */
export function deriveAnchorSnapshot(events: readonly SessionEvent[]): TaskAnchorSnapshot | undefined {
  const folded = foldGoal(events)
  const todos = foldTodos(events)
  const goal = folded.goal
  const openTodos = todos?.some(todo => todo.status !== 'completed') ?? false
  if (goal === undefined || goal.phase === 'complete') {
    return openTodos && todos !== undefined ? { todos } : undefined
  }
  if (!openTodos && goal.phase === 'active' && folded.roundsStarted === 0) return undefined
  return {
    goal: {
      objective: goal.objective,
      phase: goal.phase,
      ...goal.blockedReason === undefined ? {} : { blockedReason: goal.blockedReason.message },
      roundsStarted: folded.roundsStarted,
      maxGoalRounds: goal.maxGoalRounds,
    },
    ...todos === undefined ? {} : { todos },
  }
}

/** Render one todo group with per-group line cap and overflow marker. */
function renderTodoGroup(lines: readonly string[], cap: number): string[] {
  const visible = lines.slice(0, cap)
  const overflow = lines.length - visible.length
  return overflow > 0 ? [...visible.map(line => `  - ${line}`), `  - (+${String(overflow)} more)`] : visible.map(line => `  - ${line}`)
}

/**
 * Render the compact anchor text. The caller has already gated injection
 * (see {@link deriveAnchorSnapshot}); this function only formats.
 * @param snapshot - validated anchor snapshot.
 * @param config - deployment policy.
 * @returns the multi-line anchor text.
 */
export function renderAnchorText(snapshot: TaskAnchorSnapshot, config: Readonly<Required<TaskAnchorConfig>>): string {
  const lines: string[] = [TASK_ANCHOR_HEADER]
  const goal = snapshot.goal
  if (goal !== undefined) {
    const phaseSuffix = goal.phase === 'paused'
      ? ' (paused)'
      : goal.phase === 'blocked'
        ? ` (blocked: ${goal.blockedReason ?? 'unknown reason'})`
        : ''
    lines.push(`Objective: ${goal.objective} (round ${String(goal.roundsStarted)}/${String(goal.maxGoalRounds)})${phaseSuffix}`)
  }
  const todos = snapshot.todos ?? []
  const done = todos.filter(todo => todo.status === 'completed')
  const active = todos.filter(todo => todo.status === 'in_progress')
  const pending = todos.filter(todo => todo.status === 'pending')
  if (todos.length > 0) {
    lines.push(`Todos: ${String(done.length)} done, ${String(active.length)} active, ${String(pending.length)} pending`)
  }
  if (active.length > 0) {
    lines.push('Now:')
    lines.push(...renderTodoGroup(active.map(todo => todo.content), config.maxTodoLines))
  }
  if (pending.length > 0) {
    lines.push('Next:')
    lines.push(...renderTodoGroup(pending.map(todo => todo.content), config.maxTodoLines))
  }
  if (config.reminder) {
    lines.push('Before acting, confirm the step serves the objective or a pending item above; if not, re-read the objective.')
  }
  return lines.join('\n')
}
