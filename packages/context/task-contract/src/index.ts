/**
 * Immutable first-direct-request capture and read projection.
 * @module @deepseek-ai/dsh-task-contract
 */

import { randomUUID } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { z as zod } from 'zod'
import type { ZodType } from 'zod'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import type {} from '@deepseek-ai/dsh-session-projection'
import { decodeTaskContract, firstTaskContractRequest, foldTaskContract } from './fold.ts'
import { TASK_CONTRACT_VERSION, TaskContractId } from './runtime.ts'
import type { TaskContract } from './types.ts'

export type * from './types.ts'
export type * from './domain.ts'
export { decodeTaskContract, firstTaskContractRequest, foldTaskContract } from './fold.ts'
export { TASK_CONTRACT_VERSION, TaskContractId } from './runtime.ts'

/** Cordis plugin name used by Loader diagnostics. */
export const name = 'task-contract'
/** Earliest direct inbox request capture needs the live agent registry. */
export const inject = ['agents']

const taskContractProjectionSchema: ZodType<TaskContract | null> = zod.union([
  zod.object({
    id: zod.string().regex(/^task-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
    requestMessageId: zod.string().min(1),
    inboxEventSeq: zod.number().int().nonnegative(),
  }),
  zod.null(),
]) as ZodType<TaskContract | null>

/**
 * Apply one event to the tolerant task-contract read projection.
 * @param state - preceding task contract state.
 * @param event - candidate durable event.
 * @returns the same state for unrelated or malformed events, otherwise the whole contract.
 */
export function applyTaskContractProjection(state: TaskContract | null, event: SessionEvent): TaskContract | null {
  if (state !== null || event.type !== 'task/contract') return state
  try {
    const change = decodeTaskContract(event.data)
    return change === undefined ? state : change.task
  } catch (_invalidPersistedTaskContract) {
    return state
  }
}

/** Append the one missing contract for the earliest durable direct inbox request. */
function captureTaskContract(agent: Agent): void {
  if (foldTaskContract(agent.session.events) !== null) return
  const request = firstTaskContractRequest(agent.session.events)
  if (request === undefined) return
  agent.session.append('task/contract', {
    kind: 'task/contract',
    version: TASK_CONTRACT_VERSION,
    task: {
      id: TaskContractId(`task-${randomUUID()}`),
      requestMessageId: request.requestMessageId,
      inboxEventSeq: request.inboxEventSeq,
    },
  })
}

/**
 * Capture the earliest queued direct user request as a durable immutable task contract.
 * @param ctx - plugin context owning agent lifecycle listeners.
 */
export function apply(ctx: Context): void {
  ctx.inject(['sessionProjections'], (projectionCtx) => {
    projectionCtx.sessionProjections.register<'task-contract', TaskContract | null>({
      key: 'task-contract',
      schema: taskContractProjectionSchema,
      init: () => null,
      apply: applyTaskContractProjection,
      view: state => state,
      stateVersion: 1,
    })
  })
  ctx.on('agent/created', ({ agent }) => { captureTaskContract(agent) })
  ctx.on('agent/inbox/inserted', ({ agent }) => { captureTaskContract(agent) })
  for (const agent of ctx.agents.list()) captureTaskContract(agent)
}
