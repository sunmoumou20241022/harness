// TurnActivity: the running turn's live step feed, mounted at the chat flow's
// tail while the agent runs — a synthesis of the agent-UI families: Claude
// Code's per-step rows with a live thinking tail, Codex's restraint (muted
// rows, only the current step in primary ink, no duplication of the streamed
// narration), and Cursor/Amp's timeline rail. The header keeps the shimmer
// activity label and the elapsed clock; below it, the open turn's thinking
// phases and root tool calls render one glanceable row each, newest at the
// bottom, capped to a short recent window with an "earlier steps" lead-in.
// Steps derive from the same chat nodes the flow renders, so the feed is a
// live summary of the transcript tail, not a second source of truth.

import { useEffect, useRef, useState } from 'react'
import { IconCheckOutline14, IconThinkOutline14, StateDot } from '@deepseek-ai/dsh-client-ui-primitives'
import type { ChatViewSlotProps } from '../contract/slots.ts'
import { formatRunDuration } from './message-chrome.ts'
import {
  currentOpenTurn, deriveActivityLabel, deriveTurnActivitySteps, runningTurnStartTime,
  type TurnActivityStep,
} from './turn-activity.ts'
import a11yCss from './accessibility.module.css'
import css from './TurnActivity.module.css'

/** Step rows kept visible before the "earlier steps" lead-in (Codex-lean:
 *  a short recent window, not a transcript replay). */
const MAX_STEP_ROWS = 5

/** Locale keys that name a tool family in the feed rows. */
type ToolLabelKey =
  | 'activity.read' | 'activity.write' | 'activity.edit' | 'activity.search'
  | 'activity.bash' | 'activity.code' | 'activity.fetch' | 'activity.todos'

const TOOL_LABEL_KEYS: ReadonlyMap<string, ToolLabelKey> = new Map([
  ['read', 'activity.read'],
  ['write', 'activity.write'],
  ['edit', 'activity.edit'],
  ['grep', 'activity.search'],
  ['glob', 'activity.search'],
  ['web_search', 'activity.search'],
  ['bash', 'activity.bash'],
  ['pwsh', 'activity.bash'],
  ['run_code', 'activity.code'],
  ['web_fetch', 'activity.fetch'],
  ['todo_write', 'activity.todos'],
])

/** Row label for one step: the phase name for thinking, family verbs for tools. */
function stepLabel(step: TurnActivityStep, t: ChatViewSlotProps['t']): string {
  switch (step.kind) {
    case 'think': return t('activity.thinking')
    case 'tool': {
      const key = step.toolName !== undefined ? TOOL_LABEL_KEYS.get(step.toolName) : undefined
      return key !== undefined ? t(key) : t('activity.tool', { tool: step.toolName ?? '' })
    }
  }
}

/** Visually hidden run-state text: the glyph states are colour-only. */
function stateStatus(step: TurnActivityStep, t: ChatViewSlotProps['t']): string | null {
  switch (step.state) {
    case 'running': return t('row.running')
    case 'error': return t('row.failed')
    case 'stopped': return t('row.stopped')
    default: return null
  }
}

/** Leading glyph: pulse while running, check when done, StateDot otherwise. */
function StepGlyph({ step }: { step: TurnActivityStep }) {
  if (step.kind === 'think') return <IconThinkOutline14 size={14} />
  switch (step.state) {
    case 'running': return <span className={css.pulse} aria-hidden />
    case 'error': return <StateDot state="error" />
    case 'stopped': return <StateDot state="warning" />
    default: return <IconCheckOutline14 size={14} />
  }
}

/** One feed row: glyph + label + single-line summary (args or streaming tail). */
function ActivityStepRow({ step, t }: { step: TurnActivityStep; t: ChatViewSlotProps['t'] }) {
  const summary = step.argSummary ?? step.textTail ?? ''
  const status = stateStatus(step, t)
  return (
    <div className={css.step} data-kind={step.kind} data-state={step.state}>
      {status !== null && <span className={a11yCss.visuallyHidden}>{status}</span>}
      <span className={css.glyph} aria-hidden><StepGlyph step={step} /></span>
      <span className={css.label}>{stepLabel(step, t)}</span>
      {summary !== '' && <span className={css.summary} title={summary}>{summary}</span>}
    </div>
  )
}

/** Stable-reference derivation: recompute per snapshot, reuse the previous
 * array while nothing visible to the feed changed (Object.is selector). */
function useTurnActivitySteps(
  useSession: ChatViewSlotProps['useSession'],
  cwd: string | undefined,
): readonly TurnActivityStep[] {
  const cacheRef = useRef<{ sig: string; steps: readonly TurnActivityStep[] } | null>(null)
  return useSession(s => {
    const next = deriveTurnActivitySteps(
      s.chat.order, s.chat.nodes, currentOpenTurn(s.chat.timeline), cwd,
    )
    const sig = `${s.chat.timeline.turnOrder.length}:${next.map(step =>
      `${step.key}|${step.kind}|${step.state}|${step.toolName ?? ''}|${step.argSummary ?? ''}|${step.textTail ?? ''}`,
    ).join('\n')}`
    const cached = cacheRef.current
    if (cached !== null && cached.sig === sig) return cached.steps
    cacheRef.current = { sig, steps: next }
    return next
  })
}

/**
 * The running turn's live step feed. Mounted by ChatView while the session
 * runs; internal hooks are unconditional so mount/unmount keeps hook order.
 * @param props.useSession - conversation snapshot selector hook.
 * @param props.t - conversation locale seat.
 * @param props.cwd - session workspace root for path summaries.
 * @returns the activity header plus the open turn's step rows.
 */
export function TurnActivity({ useSession, t, cwd }: {
  useSession: ChatViewSlotProps['useSession']
  t: ChatViewSlotProps['t']
  cwd: string | undefined
}) {
  const label = useSession(s => deriveActivityLabel(s.chat.order, s.chat.nodes, t))
  const startTime = useSession(s => runningTurnStartTime(s.chat.timeline))
  const steps = useTurnActivitySteps(useSession, cwd)
  // Elapsed clock anchored to turn/start (mid-turn reloads keep the real
  // elapsed time); appears only once the turn has clearly been running.
  const [mountedAt] = useState(() => Date.now())
  const anchor = startTime ?? mountedAt
  const [elapsedMs, setElapsedMs] = useState(() => Math.max(0, Date.now() - anchor))
  useEffect(() => {
    const tick = (): void => { setElapsedMs(Math.max(0, Date.now() - anchor)) }
    tick()
    const id = setInterval(tick, 1000)
    return () => { clearInterval(id) }
  }, [anchor])
  const showClock = elapsedMs >= 15_000
  const hidden = Math.max(0, steps.length - MAX_STEP_ROWS)
  const visible = hidden > 0 ? steps.slice(hidden) : steps
  return (
    <div className={css.root} role="status" aria-live="polite">
      <div className={css.header}>
        <span className={css.headerDot} aria-hidden />
        {label}
        {showClock && (
          <span className={css.headerClock} aria-hidden>{formatRunDuration(elapsedMs, t)}</span>
        )}
      </div>
      {visible.length > 0 && (
        <div className={css.steps}>
          {hidden > 0 && (
            <div className={css.more}>{t('activity.moreSteps', { count: hidden })}</div>
          )}
          {visible.map(step => <ActivityStepRow key={step.key} step={step} t={t} />)}
        </div>
      )}
    </div>
  )
}
