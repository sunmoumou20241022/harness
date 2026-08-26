/** Package-owned immutable task-contract stream invariant. @module @deepseek-ai/dsh-task-contract/invariant */

import type { Context } from '@deepseek-ai/cordis'
import type { InvariantFailure, InvariantInstaller } from '@deepseek-ai/dsh-invariants'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import { applyTaskContractEvent, emptyTaskContractFoldState } from './fold.ts'
import type { TaskContractFoldState } from './fold.ts'

const PACKAGE_NAME = '@deepseek-ai/dsh-task-contract'

/** Cordis companion plugin name. */
export const name = 'task-contract-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

/** Copy the strict fold before staging a candidate event. */
function cloneState(state: TaskContractFoldState): TaskContractFoldState {
  return {
    task: state.task,
    firstUserRequest: state.firstUserRequest,
    inboxSplices: new Map(state.inboxSplices),
  }
}

/** Apply one event through strict decoding and attribute failures to this package. */
function applyChecked(state: TaskContractFoldState, event: SessionEvent, fail: InvariantFailure): void {
  try {
    applyTaskContractEvent(state, event)
  } catch (error) {
    /* v8 ignore next -- the strict decoder throws Error instances. */
    const message = error instanceof Error ? error.message : String(error)
    fail(`session event ${event.seq} violates the immutable task contract: ${message}`)
  }
}

/** Install independent strict folds over persisted and candidate session streams. */
const install: InvariantInstaller = Object.assign((ctx: Context, fail: InvariantFailure) => {
  const states = new WeakMap<Session, TaskContractFoldState>()
  const staged = new WeakMap<SessionEvent, { session: Session; state: TaskContractFoldState }>()
  const seed = (session: Session): TaskContractFoldState => {
    const state = emptyTaskContractFoldState()
    for (const event of session.events) applyChecked(state, event, fail)
    states.set(session, state)
    return state
  }
  const stateFor = (session: Session): TaskContractFoldState => states.get(session) ?? seed(session)

  for (const session of ctx.sessions.list()) seed(session)
  ctx.on('session/created', (session) => { seed(session) }, { global: true })
  ctx.on('internal/dispatch', (_mode, eventName, args) => {
    if (eventName !== 'session/event') return
    const [session, event] = args as [Session, SessionEvent]
    const state = cloneState(stateFor(session))
    applyChecked(state, event, fail)
    staged.set(event, { session, state })
  }, { global: true })
  ctx.on('session/event', (session, event) => {
    const candidate = staged.get(event)
    /* v8 ignore next 2 -- session-store publication always follows pre-commit staging of the exact callback arguments. */
    if (candidate === undefined || candidate.session !== session) {
      return fail('session/event reached publication without matching task-contract validation')
    }
    staged.delete(event)
    states.set(session, candidate.state)
  }, { global: true })
}, { inject: ['sessions'] })

/**
 * Register the task-contract invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the registration disposer.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
