/** Package-owned invariant for the active Task Surface lifecycle. @module @deepseek-ai/dsh-task-surface/invariant */

import type { Context } from '@deepseek-ai/cordis'
import type { InvariantFailure, InvariantInstaller } from '@deepseek-ai/dsh-invariants'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import { applyTaskSurfaceEvent, emptyTaskSurfaceProjection } from './projection.ts'
import type { TaskSurfaceProjection } from './types.ts'

const PACKAGE_NAME = '@deepseek-ai/dsh-task-surface'

/** Cordis companion plugin name. */
export const name = 'task-surface-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/** Copy the immutable projection before validating a candidate event. */
function cloneState(state: TaskSurfaceProjection): TaskSurfaceProjection {
  return { active: state.active === null ? null : { ...state.active } }
}

/** Apply strict lifecycle replay and attribute failures to this package. */
function applyChecked(state: TaskSurfaceProjection, event: SessionEvent, fail: InvariantFailure): TaskSurfaceProjection {
  try {
    return applyTaskSurfaceEvent(state, event)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    fail(`session event ${event.seq} violates the Task Surface lifecycle: ${message}`)
    return state
  }
}

/** Install an independent strict fold over persisted and candidate events. */
const install: InvariantInstaller = Object.assign((ctx: Context, fail: InvariantFailure) => {
  const states = new WeakMap<Session, TaskSurfaceProjection>()
  const staged = new WeakMap<SessionEvent, { session: Session; state: TaskSurfaceProjection }>()
  const seed = (session: Session): TaskSurfaceProjection => {
    let state = emptyTaskSurfaceProjection()
    for (const event of session.events) state = applyChecked(state, event, fail)
    states.set(session, state)
    return state
  }
  const stateFor = (session: Session): TaskSurfaceProjection => states.get(session) ?? seed(session)

  for (const session of ctx.sessions.list()) seed(session)
  ctx.on('session/created', (session) => { seed(session) }, { global: true })
  ctx.on('internal/dispatch', (_mode, eventName, args) => {
    if (eventName !== 'session/event') return
    const [session, event] = args as [Session, SessionEvent]
    const state = cloneState(stateFor(session))
    const next = applyChecked(state, event, fail)
    staged.set(event, { session, state: next })
  }, { global: true })
  ctx.on('session/event', (session, event) => {
    const candidate = staged.get(event)
    if (candidate === undefined || candidate.session !== session) {
      return fail('session/event reached publication without matching Task Surface validation')
    }
    staged.delete(event)
    states.set(session, candidate.state)
  }, { global: true })
}, { inject: ['sessions'] })

/**
 * Register the Task Surface lifecycle invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration disposer.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
