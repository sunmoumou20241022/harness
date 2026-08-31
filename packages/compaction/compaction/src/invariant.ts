/** Package-owned compaction log-stream invariants. @module @deepseek-ai/dsh-compaction/invariant */

import type { Context } from '@deepseek-ai/cordis'
import { isReplacementSurfaceEvent } from '@deepseek-ai/dsh-session'
import type { Session, SessionEvent } from '@deepseek-ai/dsh-session'
import type { InvariantFailure, InvariantInstaller } from '@deepseek-ai/dsh-invariants'
import type { CompactionId } from './brand.ts'
import { isCompactCheckpointSource } from './checkpoint.ts'
import type { CompactionCheckpointSource } from './checkpoint.ts'
import type {} from './types.ts'

const PACKAGE_NAME = '@deepseek-ai/dsh-compaction'

/** Cordis companion plugin name. */
export const name = 'compaction-invariant'
/** Service required before the companion can reserve package ownership. */
export const inject = ['invariants']

interface CompactionTrace {
  compactionId: CompactionId
  sourceCommandId: string | undefined
  startSeq: number
  turn: number | null
  summarized: boolean
}

interface SessionTrace {
  openTurn: number | null
  compaction: CompactionTrace | undefined
}

type CompactionTransition =
  | { kind: 'start'; compactionId: CompactionId; sourceCommandId: string | undefined; startSeq: number; turn: number | null }
  | { kind: 'summary'; compactionId: CompactionId; sourceCommandId: string | undefined; startSeq: number; turn: number | null }
  | { kind: 'end' }
  | { kind: 'end-seed' }

/** Require a durable opaque identity to be a non-empty string. */
function validateId(value: unknown, label: string, fail: InvariantFailure): asserts value is string {
  if (typeof value !== 'string' || value.length === 0) fail(`${label} must be a non-empty string`)
}

/** Keep the optional initiating command identity stable across one transaction. */
function validateSourceCommandId(
  eventType: string,
  value: unknown,
  expected: string | undefined,
  fail: InvariantFailure,
): void {
  if (value !== undefined) validateId(value, `${eventType} sourceCommandId`, fail)
  if (value !== expected) {
    fail(`${eventType} sourceCommandId ${String(value)} does not match compaction/start sourceCommandId ${String(expected)}`)
  }
}

/** Validate one replacement checkpoint against its open compaction transaction. */
function validateCheckpoint(
  trace: SessionTrace,
  event: SessionEvent<'user/message'> & { surfaceOp: { op: 'replace'; start: number; end: number } },
  events: readonly SessionEvent[],
  fail: InvariantFailure,
): void {
  const source = event.data.source as typeof event.data.source & Partial<CompactionCheckpointSource>
  validateId(source.compactionId, 'compaction checkpoint compactionId', fail)
  if (source.sourceCommandId !== undefined) {
    validateId(source.sourceCommandId, 'compaction checkpoint sourceCommandId', fail)
  }
  const open = trace.compaction
  if (open === undefined) fail('compaction checkpoint has no matching compaction/start')
  if (source.compactionId !== open.compactionId) {
    fail(`compaction checkpoint id ${source.compactionId} does not match compaction/start id ${open.compactionId}`)
  }
  validateSourceCommandId('compaction checkpoint', source.sourceCommandId, open.sourceCommandId, fail)

  const sourceSeqs = event.sourceEventSeqs
  if (sourceSeqs === undefined || sourceSeqs.length < 2) {
    fail('compaction checkpoint sourceEventSeqs must cite compaction/start and compaction/summary')
  }
  if (sourceSeqs[0] !== open.startSeq) {
    fail(`compaction checkpoint sourceEventSeqs[0] ${String(sourceSeqs[0])} does not match compaction/start seq ${open.startSeq}`)
  }
  const summarySeq = sourceSeqs[1]
  const summaryEvent = summarySeq === undefined ? undefined : events[summarySeq]
  if (summaryEvent === undefined || summaryEvent.type !== 'compaction/summary') {
    fail('compaction checkpoint sourceEventSeqs[1] must identify its compaction/summary')
  }
  if (summaryEvent !== undefined && summaryEvent.type === 'compaction/summary') {
    if (summaryEvent.data.compactionId !== source.compactionId) {
      fail(`compaction checkpoint cited summary id ${summaryEvent.data.compactionId} does not match checkpoint id ${source.compactionId}`)
    }
    if (summarySeq !== event.seq - 1) {
      fail('compaction checkpoint must immediately follow its compaction/summary')
    }
    if (event.surfaceOp.start !== summaryEvent.data.shadowedRange.start
      || event.surfaceOp.end !== summaryEvent.data.shadowedRange.end) {
      fail('compaction checkpoint replacement range must match its compaction/summary shadowedRange')
    }
    const shadowedSeqs = sourceSeqs.slice(2)
    if (shadowedSeqs.length !== summaryEvent.data.shadowedSeqs.length
      || shadowedSeqs.some((seq, index) => seq !== summaryEvent.data.shadowedSeqs[index])) {
      fail('compaction checkpoint sourceEventSeqs after the lifecycle events must match its compaction/summary shadowedSeqs')
    }
  }
}

/** Compaction starts still unmatched when a later seed boundary made them stale. */
function inheritedOrphanStartSeqs(
  events: readonly SessionEvent[],
): ReadonlySet<number> {
  const stale = new Set<number>()
  let openStartSeq: number | undefined
  for (const event of events) {
    if (event.type === 'compaction/start') {
      openStartSeq = event.seq
    } else if (event.type === 'compaction/end') {
      openStartSeq = undefined
    } else if (event.type === 'session/end-seed') {
      if (openStartSeq !== undefined) stale.add(openStartSeq)
      openStartSeq = undefined
    }
  }
  return stale
}

/** Keep every live compaction bracket on one side of each turn boundary. */
function validateTurnBoundary(
  trace: SessionTrace,
  event: SessionEvent,
  fail: InvariantFailure,
): void {
  if (
    (event.type !== 'turn/start' && event.type !== 'turn/end')
    || trace.compaction === undefined
  ) return
  const owner = trace.compaction.turn === null
    ? 'standalone compaction'
    : `compaction for turn ${trace.compaction.turn}`
  fail(`${event.type} cannot cross an open ${owner}`)
}

/** Advance the committed turn cursor after its boundary has been accepted. */
function applyTurnBoundary(trace: SessionTrace, event: SessionEvent): boolean {
  if (event.type === 'turn/start') {
    trace.openTurn = event.data.turn
    return true
  }
  if (event.type === 'turn/end') {
    trace.openTurn = null
    return true
  }
  return false
}

/** Require a numbered bracket inside its exact turn, or a standalone bracket between turns. */
function validateOwner(
  owner: number | null,
  openTurn: number | null,
  eventType: 'compaction/start' | 'compaction/summary' | 'compaction/end',
  fail: InvariantFailure,
): void {
  if (owner === null) {
    if (openTurn !== null) fail(`${eventType} is standalone but turn ${openTurn} is open`)
    return
  }
  if (openTurn === null) fail(`${eventType} for turn ${owner} appended outside any open turn`)
  if (owner !== openTurn) fail(`${eventType} names turn ${owner} but open turn is ${openTurn}`)
}

/** Resolve the original user-message leaves a summary may preserve from its current shadowed surface. */
function preservableUserMessageSeqs(
  events: readonly SessionEvent[],
  shadowedSeqs: readonly number[],
): ReadonlySet<number> {
  const leaves = new Set<number>()
  for (const shadowedSeq of shadowedSeqs) {
    const shadowed = events[shadowedSeq]
    if (shadowed === undefined || shadowed.type !== 'user/message') continue
    if (!isCompactCheckpointSource(shadowed.data.source)) {
      leaves.add(shadowedSeq)
      continue
    }

    // A checkpoint replaces the previous surface generation. Its producing
    // summary carries the original protected leaves, so a later summary may
    // name those leaves even though only this checkpoint is directly shadowed.
    const checkpointSource = shadowed.data.source as typeof shadowed.data.source & Partial<CompactionCheckpointSource>
    const summarySeq = shadowed.sourceEventSeqs?.[1]
    const summaryEvent = summarySeq === undefined ? undefined : events[summarySeq]
    if (summaryEvent === undefined
      || summaryEvent.type !== 'compaction/summary'
      || summaryEvent.data.compactionId !== checkpointSource.compactionId) continue
    for (const protectedSeq of summaryEvent.data.protectedUserMessageSeqs ?? []) {
      const original = events[protectedSeq]
      if (original?.type === 'user/message' && !isCompactCheckpointSource(original.data.source)) {
        leaves.add(protectedSeq)
      }
    }
  }
  return leaves
}

/** Validate one compaction event without advancing committed trace state. */
function validateCompactionEvent(
  trace: SessionTrace,
  event: SessionEvent,
  events: readonly SessionEvent[],
  fail: InvariantFailure,
): CompactionTransition | undefined {
  if (event.type === 'session/end-seed') return { kind: 'end-seed' }
  if (event.type === 'user/message'
    && isReplacementSurfaceEvent(event)
    && isCompactCheckpointSource(event.data.source)) {
    validateCheckpoint(trace, event, events, fail)
    return undefined
  }
  if (event.type !== 'compaction/start' && event.type !== 'compaction/summary' && event.type !== 'compaction/end') {
    return undefined
  }
  const open = trace.compaction
  if (event.type === 'compaction/start') {
    validateId(event.data.compactionId, 'compaction/start compactionId', fail)
    if (event.data.sourceCommandId !== undefined) {
      validateId(event.data.sourceCommandId, 'compaction/start sourceCommandId', fail)
    }
    if (open !== undefined) {
      const owner = open.turn === null ? 'standalone compaction' : `turn ${open.turn}`
      fail(`compaction/start while ${owner} is still compacting`)
    }
    validateOwner(event.data.turn, trace.openTurn, event.type, fail)
    return {
      kind: 'start',
      compactionId: event.data.compactionId,
      sourceCommandId: event.data.sourceCommandId,
      startSeq: event.seq,
      turn: event.data.turn,
    }
  }
  if (event.type === 'compaction/summary') {
    validateId(event.data.compactionId, 'compaction/summary compactionId', fail)
    if (event.data.sourceCommandId !== undefined) {
      validateId(event.data.sourceCommandId, 'compaction/summary sourceCommandId', fail)
    }
    if (open === undefined) fail('compaction/summary has no matching compaction/start')
    if (event.data.compactionId !== open.compactionId) {
      fail(`compaction/summary id ${event.data.compactionId} does not match compaction/start id ${open.compactionId}`)
    }
    validateSourceCommandId('compaction/summary', event.data.sourceCommandId, open.sourceCommandId, fail)
    validateOwner(open.turn, trace.openTurn, event.type, fail)
    if (open.summarized) fail('compaction/summary repeated within one compaction')
    const seqs = event.data.shadowedSeqs
    if (seqs.length === 0) fail('compaction/summary shadowedSeqs must be non-empty')
    if (seqs[0] !== event.data.shadowedRange.start || seqs.at(-1) !== event.data.shadowedRange.end) {
      fail('compaction/summary shadowedRange must match the first and last shadowedSeqs')
    }
    if (!Number.isSafeInteger(event.data.shadowedTokenCount) || event.data.shadowedTokenCount < 0) {
      fail('compaction/summary shadowedTokenCount must be a non-negative safe integer')
    }
    const protectedSeqs = event.data.protectedUserMessageSeqs
    if (protectedSeqs !== undefined) {
      // Surface order is not numeric order (a prior replacement node carries a
      // high seq at an early position), so order is not asserted here. Direct
      // protected messages are current nodes; inherited messages are original
      // leaves named by a shadowed checkpoint's producing summary.
      if (!Array.isArray(protectedSeqs) || protectedSeqs.length === 0) {
        fail('compaction/summary protectedUserMessageSeqs must be a non-empty array when present')
      } else {
        const preservable = preservableUserMessageSeqs(events, seqs)
        const seen = new Set<number>()
        for (const seq of protectedSeqs) {
          if (!Number.isSafeInteger(seq) || seq < 0) {
            fail('compaction/summary protectedUserMessageSeqs must contain non-negative safe integers')
            break
          }
          if (seen.has(seq)) {
            fail(`compaction/summary protectedUserMessageSeqs entry ${seq} is repeated`)
            break
          }
          if (!preservable.has(seq)) {
            fail(`compaction/summary protectedUserMessageSeqs entry ${seq} is not a user-message leaf reachable from the shadowed surface`)
            break
          }
          seen.add(seq)
        }
      }
    }
    const protectedTokenCount = event.data.protectedTokenCount
    if (protectedTokenCount !== undefined
      && (!Number.isSafeInteger(protectedTokenCount) || protectedTokenCount < 0)) {
      fail('compaction/summary protectedTokenCount must be a non-negative safe integer')
    }
    return {
      kind: 'summary',
      compactionId: open.compactionId,
      sourceCommandId: open.sourceCommandId,
      startSeq: open.startSeq,
      turn: open.turn,
    }
  }
  validateId(event.data.compactionId, 'compaction/end compactionId', fail)
  if (event.data.sourceCommandId !== undefined) {
    validateId(event.data.sourceCommandId, 'compaction/end sourceCommandId', fail)
  }
  if (open === undefined) fail('compaction/end has no matching compaction/start')
  if (event.data.compactionId !== open.compactionId) {
    fail(`compaction/end id ${event.data.compactionId} does not match compaction/start id ${open.compactionId}`)
  }
  validateSourceCommandId('compaction/end', event.data.sourceCommandId, open.sourceCommandId, fail)
  if (event.data.turn !== open.turn) {
    fail(`compaction/end owner ${String(event.data.turn)} does not match compaction/start owner ${String(open.turn)}`)
  }
  validateOwner(open.turn, trace.openTurn, event.type, fail)
  if (event.data.error === undefined && !open.summarized) {
    fail('successful compaction/end requires one compaction/summary')
  }
  return { kind: 'end' }
}

/** Apply one committed compaction transition. */
function applyCompactionTransition(
  transition: CompactionTransition,
): CompactionTrace | undefined {
  if (transition.kind === 'start') {
    return {
      compactionId: transition.compactionId,
      sourceCommandId: transition.sourceCommandId,
      startSeq: transition.startSeq,
      turn: transition.turn,
      summarized: false,
    }
  }
  if (transition.kind === 'summary') {
    return {
      compactionId: transition.compactionId,
      sourceCommandId: transition.sourceCommandId,
      startSeq: transition.startSeq,
      turn: transition.turn,
      summarized: true,
    }
  }
  return undefined
}

/** Install compaction start/summary/end checks. */
// Event owners keep precommit staging local so their vocabularies never move into a central helper.
/* jscpd:ignore-start */
const install: InvariantInstaller = Object.assign((ctx: Context, fail: InvariantFailure) => {
  const traces = new WeakMap<Session, SessionTrace>()
  const staged = new WeakMap<SessionEvent, { session: Session; transition: CompactionTransition }>()
  const seed = (session: Session): SessionTrace => {
    const trace: SessionTrace = { openTurn: null, compaction: undefined }
    traces.set(session, trace)
    const staleOrphanStartSeqs = inheritedOrphanStartSeqs(session.events)
    for (const event of session.events) {
      // Constructor-seed repair boundaries can precede the end-seed marker
      // that proves an inherited orphan stale. Replay that inherited prefix
      // without letting the soon-to-be-cleared bracket veto its repair.
      if (
        trace.compaction === undefined
        || !staleOrphanStartSeqs.has(trace.compaction.startSeq)
      ) {
        validateTurnBoundary(trace, event, fail)
      }
      const transition = validateCompactionEvent(trace, event, session.events, fail)
      if (transition !== undefined) trace.compaction = applyCompactionTransition(transition)
      applyTurnBoundary(trace, event)
    }
    return trace
  }
  const traceFor = (session: Session): SessionTrace => traces.get(session) ?? seed(session)

  for (const session of ctx.sessions.list()) seed(session)
  ctx.on('session/created', (session) => { seed(session) }, { global: true })
  ctx.on('session/event', (session, event) => {
    const trace = traceFor(session)
    validateTurnBoundary(trace, event, fail)
    if (applyTurnBoundary(trace, event)) return
    if (event.type !== 'session/end-seed'
      && event.type !== 'compaction/start'
      && event.type !== 'compaction/summary'
      && event.type !== 'compaction/end') return
    const candidate = staged.get(event)
    /* v8 ignore next -- internal/dispatch stages every compaction event */
    if (candidate === undefined || candidate.session !== session) return fail('compaction event published without pre-commit validation')
    staged.delete(event)
    trace.compaction = applyCompactionTransition(candidate.transition)
  }, { global: true })
  ctx.on('internal/dispatch', (_mode, eventName, args) => {
    if (eventName !== 'session/event') return
    const [session, event] = args as [Session, SessionEvent]
    const trace = traceFor(session)
    validateTurnBoundary(trace, event, fail)
    const transition = validateCompactionEvent(trace, event, session.events, fail)
    if (transition !== undefined) staged.set(event, { session, transition })
  }, { global: true })
}, { inject: ['sessions'] })
/* jscpd:ignore-end */

/**
 * Register the compact invariant companion.
 * @param ctx - Cordis context carrying the invariant service.
 * @returns the installed registration's disposer after setup succeeds.
 */
export const apply = (ctx: Context): Promise<() => void> =>
  Promise.resolve(ctx.invariants.register(PACKAGE_NAME, install))
