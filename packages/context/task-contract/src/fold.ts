/** Strict replay fold and decoder for immutable task contracts. */

import type { MessageId } from '@deepseek-ai/dsh-llm'
import type { SessionEvent, UserMessage } from '@deepseek-ai/dsh-session'
import { TASK_CONTRACT_VERSION, TaskContractId } from './runtime.ts'
import type { TaskContract } from './types.ts'
import type { TaskContractEventData } from './domain.ts'

const TASK_ID = /^task-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/** Mutable state used only while folding one contiguous session log. */
export interface TaskContractFoldState {
  task: TaskContract | undefined
  firstUserRequest: { readonly inboxEventSeq: number; readonly requestMessageId: MessageId } | undefined
  readonly inboxSplices: Map<number, readonly UserMessage[]>
}

/**
 * Create an empty strict task-contract fold state.
 * @returns accumulator with no task and no prior inbox splice.
 */
export function emptyTaskContractFoldState(): TaskContractFoldState {
  return { task: undefined, firstUserRequest: undefined, inboxSplices: new Map() }
}

/** Whether a value is a non-array JSON object. */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Require an exact key set. */
function requireKeys(value: Record<string, unknown>, expected: readonly string[], subject: string): void {
  if (Object.keys(value).sort().join(',') !== [...expected].sort().join(',')) {
    throw new Error(`${subject} must have exactly ${[...expected].sort().join(',')} fields`)
  }
}

/** Decode the complete immutable task value. */
function decodeTask(value: unknown): TaskContract {
  if (!isRecord(value)) throw new Error('task contract task must be a record')
  requireKeys(value, ['id', 'inboxEventSeq', 'requestMessageId'], 'task contract task')
  if (typeof value['id'] !== 'string' || !TASK_ID.test(value['id'])) {
    throw new Error('task contract task.id must be a canonical task UUID')
  }
  if (typeof value['requestMessageId'] !== 'string' || value['requestMessageId'].length === 0) {
    throw new Error('task contract task.requestMessageId must be a non-empty string')
  }
  if (typeof value['inboxEventSeq'] !== 'number'
    || !Number.isSafeInteger(value['inboxEventSeq']) || value['inboxEventSeq'] < 0) {
    throw new Error('task contract task.inboxEventSeq must be a non-negative safe integer')
  }
  return {
    id: TaskContractId(value['id']),
    requestMessageId: value['requestMessageId'] as MessageId,
    inboxEventSeq: value['inboxEventSeq'],
  }
}

/**
 * Decode an event payload that declares itself as a task contract.
 * @param value - candidate event payload.
 * @returns decoded contract event, or undefined for another payload kind.
 */
export function decodeTaskContract(value: unknown): TaskContractEventData | undefined {
  if (!isRecord(value) || value['kind'] !== 'task/contract') return undefined
  if (value['version'] !== TASK_CONTRACT_VERSION) {
    throw new Error(`unsupported task contract version ${String(value['version'])}`)
  }
  requireKeys(value, ['kind', 'task', 'version'], 'task contract event')
  return { kind: 'task/contract', version: TASK_CONTRACT_VERSION, task: decodeTask(value['task']) }
}

/**
 * Apply one event to the strict task-contract fold.
 * @param state - mutable fold state covering the preceding session prefix.
 * @param event - next session event in sequence order.
 */
export function applyTaskContractEvent(state: TaskContractFoldState, event: SessionEvent): void {
  if (event.type === 'agent/inbox/spliced') {
    state.inboxSplices.set(event.seq, event.data.inserted)
    if (state.firstUserRequest === undefined) {
      const request = event.data.inserted.find(message => message.source.kind === 'user')
      if (request !== undefined) {
        state.firstUserRequest = { inboxEventSeq: event.seq, requestMessageId: request.id }
      }
    }
    return
  }
  if (event.type !== 'task/contract') return
  const change = decodeTaskContract(event.data)
  /* v8 ignore next -- the declared durable event type always carries its own kind. */
  if (change === undefined) throw new Error(`task contract at session event ${event.seq} has an invalid kind`)
  if (state.task !== undefined) throw new Error('task contract may be admitted only once per session')
  const task = change.task
  if (task.inboxEventSeq >= event.seq) {
    throw new Error('task contract inboxEventSeq must precede its task event')
  }
  const inserted = state.inboxSplices.get(task.inboxEventSeq)
  if (inserted === undefined) {
    throw new Error(`task contract references missing inbox splice ${task.inboxEventSeq}`)
  }
  const request = inserted.find(message => message.id === task.requestMessageId)
  if (request === undefined) {
    throw new Error(`task contract request message is absent from inbox splice ${task.inboxEventSeq}`)
  }
  if (request.source.kind !== 'user') {
    throw new Error('task contract request message must have user source')
  }
  const first = state.firstUserRequest
  if (first === undefined
    || task.inboxEventSeq !== first.inboxEventSeq
    || task.requestMessageId !== first.requestMessageId) {
    throw new Error('task contract must reference the earliest direct user inbox request')
  }
  state.task = task
}

/**
 * Find the earliest direct user request ever admitted to the durable inbox.
 * @param events - session events in sequence order.
 * @returns the immutable inbox splice/message join, or undefined before direct user input.
 */
export function firstTaskContractRequest(
  events: readonly SessionEvent[],
): { readonly inboxEventSeq: number; readonly requestMessageId: MessageId } | undefined {
  const state = emptyTaskContractFoldState()
  for (const event of events) applyTaskContractEvent(state, event)
  return state.firstUserRequest === undefined ? undefined : { ...state.firstUserRequest }
}

/**
 * Fold the one immutable task contract from a contiguous session event log.
 * @param events - session events in sequence order.
 * @returns a detached task contract, or null when no direct request was queued.
 */
export function foldTaskContract(events: readonly SessionEvent[]): TaskContract | null {
  const state = emptyTaskContractFoldState()
  for (const event of events) applyTaskContractEvent(state, event)
  return state.task === undefined ? null : { ...state.task }
}
