/**
 * Task anchor: the anti-drift working-memory layer. Before every Nth model
 * step, the current goal (folded from `goal/change` events) and todo
 * progress (folded from `todo/write` events) are re-injected as one compact
 * user message, so a long task keeps its objective and remaining work in the
 * model's recent context. The previous anchor message is replaced, never
 * accumulated; sessions without an open goal or unfinished todos stay quiet.
 *
 * The anchor is an enhancement, not a critical path: a malformed session
 * fold logs a warning and skips injection for that step instead of failing
 * the step itself.
 *
 * @module @deepseek-ai/dsh-task-anchor
 */

import type { Context } from '@deepseek-ai/cordis'
import type { Agent, PreStepDecision } from '@deepseek-ai/dsh-agent'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { UserMessage } from '@deepseek-ai/dsh-session'
import z from '@deepseek-ai/schemastery'
import { assertAnchorText, assertTaskAnchorSnapshot } from './invariant.ts'
import { deriveAnchorSnapshot, renderAnchorText, TASK_ANCHOR_DEFAULTS } from './runtime.ts'
import type { TaskAnchorConfig, TaskAnchorSnapshot } from './types.ts'

export { assertAnchorText, assertTaskAnchorSnapshot } from './invariant.ts'
export { deriveAnchorSnapshot, foldTodos, renderAnchorText, TASK_ANCHOR_DEFAULTS, TASK_ANCHOR_HEADER } from './runtime.ts'
export type { TaskAnchorConfig, TaskAnchorSnapshot, TaskAnchorSource } from './types.ts'

/** Cordis plugin name used by Loader diagnostics. */
export const name = 'task-anchor'

/** Schemastery configuration for the task-anchor plugin. */
export const Config: z<TaskAnchorConfig> = z.object({
  injectEverySteps: z.number().step(1).min(1).default(1),
  maxTodoLines: z.number().step(1).min(1).default(6),
  reminder: z.boolean().default(true),
})

/** Check whether a pending user message is a task-anchor injection. */
function isAnchorContext(message: UserMessage): boolean {
  return message.source.kind === 'task-anchor'
}

/** Per-agent step counter for injectEverySteps throttling (process-local). */
const stepCounts = new WeakMap<Agent, { count: number }>()

/**
 * Register the task-anchor plugin: one `agent/pre-step` listener that swaps
 * in a fresh anchor message at the configured cadence.
 * @param ctx - plugin context.
 * @param config - deployment anchor policy.
 */
export function apply(ctx: Context, config?: TaskAnchorConfig): void {
  const resolved: Required<TaskAnchorConfig> = {
    injectEverySteps: Math.max(1, Math.trunc(config?.injectEverySteps ?? TASK_ANCHOR_DEFAULTS.injectEverySteps)),
    maxTodoLines: Math.max(1, Math.trunc(config?.maxTodoLines ?? TASK_ANCHOR_DEFAULTS.maxTodoLines)),
    reminder: config?.reminder ?? TASK_ANCHOR_DEFAULTS.reminder,
  }

  ctx.on('agent/pre-step', async (
    { agent, signal }: { agent: Agent; signal: AbortSignal },
    next: () => Promise<PreStepDecision>,
  ): Promise<PreStepDecision> => {
    const decision = await next()
    signal.throwIfAborted()
    if (decision.kind === 'reject') return decision

    const counter = stepCounts.get(agent) ?? { count: 0 }
    counter.count += 1
    stepCounts.set(agent, counter)

    // Replace any unconsumed anchor from a rejected earlier step; a fresh one
    // is prepended only on the injection cadence.
    const pending = agent.inbox.nextStep.filter(isAnchorContext)
    for (const message of pending) agent.inbox.remove(message.id)
    if (counter.count % resolved.injectEverySteps !== 0) return decision

    let snapshot: TaskAnchorSnapshot | undefined
    try {
      snapshot = deriveAnchorSnapshot(agent.session.events)
    } catch (error) {
      ctx.logger.warn('task-anchor: skipping injection after a malformed session fold: %s', error)
      return decision
    }
    if (snapshot === undefined) return decision

    assertTaskAnchorSnapshot(snapshot)
    const text = renderAnchorText(snapshot, resolved)
    assertAnchorText(text)
    agent.inbox.prepend('next-step', createUserMessage({
      content: [{ type: 'text', text }],
      source: { kind: 'task-anchor' },
    }))
    return decision
  })
}
