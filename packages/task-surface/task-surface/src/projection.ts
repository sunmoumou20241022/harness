/** Session-log fold and projection for the active Task Surface occurrence. */

import type { SessionEvent } from '@deepseek-ai/dsh-session'
import {
  decodeTaskSurfaceDismissed,
  decodeTaskSurfacePresentationMeta,
} from './parser.ts'
import type { TaskSurfaceActiveOccurrence, TaskSurfaceProjection } from './types.ts'

/** Return a fresh empty active-occurrence projection.
 * @returns an empty projection with no active occurrence.
 */
export function emptyTaskSurfaceProjection(): TaskSurfaceProjection {
  return { active: null }
}

function resultOccurrence(event: Extract<SessionEvent, { type: 'tool/result' }>): TaskSurfaceActiveOccurrence | undefined {
  try {
    const meta = decodeTaskSurfacePresentationMeta(event.data.meta)
    if (meta === undefined) return undefined
    return { callId: event.data.message.source.callId, surfaceId: meta.surfaceId }
  } catch {
    return undefined
  }
}

/**
 * Apply one event to the tolerant read projection.
 * @param state - projection covering all prior events.
 * @param event - next committed session event.
 * @returns the next projection, retaining the same reference when irrelevant.
 */
export function applyTaskSurfaceProjection(state: TaskSurfaceProjection, event: SessionEvent): TaskSurfaceProjection {
  if (event.type === 'tool/result') {
    if (state.active !== null) return state
    const occurrence = resultOccurrence(event)
    return occurrence === undefined ? state : { active: occurrence }
  }
  if (event.type === 'user/message') {
    return state.active === null ? state : { active: null }
  }
  if (event.type !== 'task-surface/dismissed') return state
  if (state.active === null) return state
  try {
    const dismissal = decodeTaskSurfaceDismissed(event.data)
    return dismissal?.surfaceId === state.active.surfaceId ? { active: null } : state
  } catch {
    return state
  }
}

/** Apply the projection over a contiguous session event sequence.
 * @param events - committed session events in sequence order.
 * @returns the tolerant active-occurrence projection.
 */
export function foldTaskSurface(events: readonly SessionEvent[]): TaskSurfaceProjection {
  let state = emptyTaskSurfaceProjection()
  for (const event of events) state = applyTaskSurfaceProjection(state, event)
  return state
}

/** Strict replay fold used by host invariants and durable-read validation.
 * @param state - projection covering all prior events.
 * @param event - next committed session event.
 * @returns the next strictly replayed projection.
 */
export function applyTaskSurfaceEvent(state: TaskSurfaceProjection, event: SessionEvent): TaskSurfaceProjection {
  if (event.type === 'tool/result') {
    const occurrence = (() => {
      const meta = decodeTaskSurfacePresentationMeta(event.data.meta)
      if (meta === undefined) return undefined
      return { callId: event.data.message.source.callId, surfaceId: meta.surfaceId }
    })()
    if (occurrence === undefined) return state
    if (state.active !== null) throw new Error('Task Surface cannot open while another occurrence is active')
    return { active: occurrence }
  }
  if (event.type === 'user/message') return { active: null }
  if (event.type !== 'task-surface/dismissed') return state
  const dismissal = decodeTaskSurfaceDismissed(event.data)
  if (dismissal === undefined) return state
  if (state.active === null || state.active.surfaceId !== dismissal.surfaceId) {
    throw new Error('Task Surface dismissal must match the active occurrence')
  }
  return { active: null }
}
