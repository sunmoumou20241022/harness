// Pure derivation of the running turn's activity feed: one glanceable row per
// assistant thinking/response phase and per root tool call of the OPEN turn,
// oldest first so the feed reads like a checklist building downward. The
// derivation returns pure data (kind, state, wire tool name, one-line
// summaries); localized labels are applied at render time in TurnActivity so
// this module stays free of locale state and unit-testable against fixtures.

import type {
  ChatNodeStore, ConversationTimelineSnapshot, RunningToolCall, ToolCallBlock, ToolResultNode,
} from '@deepseek-ai/dsh-client-runtime/client'
import type { ChatViewSlotProps } from '../contract/slots.ts'

/** Which phase a step row represents. Assistant narration is deliberately
 *  absent: the transcript streams it in place, so quoting it again in the
 *  feed would be duplication, not summary. */
export type ActivityStepKind = 'think' | 'tool'

/** Lifecycle of one step row; mirrors the Tool row states. */
export type ActivityStepState = 'running' | 'ok' | 'error' | 'stopped'

/** One glanceable step of the running turn's feed. */
export interface TurnActivityStep {
  /** Stable identity: the owning node key (+ phase suffix for assistant steps). */
  readonly key: string
  readonly kind: ActivityStepKind
  readonly state: ActivityStepState
  /** Wire tool name (tool steps only). */
  readonly toolName?: string
  /** Args-derived one-line summary, cwd-relativized (tool steps only). */
  readonly argSummary?: string
  /** Think/respond text: the streaming tail while running, else the opening line. */
  readonly textTail?: string
}

/** Read-only shape the derivation needs from chat view nodes. */
export interface ActivityNodeStore {
  get(key: string): { kind: string; data: unknown; location?: unknown } | undefined
}

const EMPTY_STEPS: readonly TurnActivityStep[] = []

/**
 * The latest turn still open in the timeline, or null when every visible turn
 * has closed (the activity feed then shows the header only).
 * @param timeline - conversation timeline snapshot.
 * @returns the open turn's number, newest first.
 */
export function currentOpenTurn(timeline: ConversationTimelineSnapshot): number | null {
  for (let i = timeline.turnOrder.length - 1; i >= 0; i--) {
    const turn = timeline.turns.get(timeline.turnOrder[i]!)
    if (turn?.status === 'open') return turn.turn
  }
  return null
}

function firstLine(text: string): string {
  const newline = text.indexOf('\n')
  return newline === -1 ? text : text.slice(0, newline)
}

function latestLine(text: string): string {
  const visible = text.trimEnd()
  const newline = visible.lastIndexOf('\n')
  return newline === -1 ? visible : visible.slice(newline + 1)
}

/** Summary key preference per known tool (mirrors the ui-tool row families). */
const TOOL_SUMMARY_KEYS: ReadonlyMap<string, readonly string[]> = new Map([
  ['bash', ['description', 'command']],
  ['pwsh', ['description', 'command']],
  ['read', ['path', 'file_path']],
  ['write', ['path', 'file_path']],
  ['edit', ['path', 'file_path']],
  ['grep', ['pattern']],
  ['glob', ['pattern']],
  ['web_search', ['query']],
  ['web_fetch', ['url']],
  ['run_code', ['description']],
])

/**
 * One-line argument summary for a tool call: the tool family's preferred key
 * (command/description for shells, path for file tools, query/pattern for
 * searches), falling back to the first string argument, then the raw text.
 * @param toolName - wire tool name.
 * @param argsRaw - raw JSON arguments string (may be mid-stream or non-JSON).
 * @returns the first line of the best summary candidate; '' when nothing usable.
 */
export function toolArgSummary(toolName: string, argsRaw: string): string {
  if (argsRaw === '') return ''
  let parsed: unknown
  try {
    parsed = JSON.parse(argsRaw)
  } catch {
    return firstLine(argsRaw)
  }
  if (typeof parsed !== 'object' || parsed === null) return firstLine(argsRaw)
  const args = parsed as Record<string, unknown>
  for (const key of TOOL_SUMMARY_KEYS.get(toolName) ?? []) {
    const value = args[key]
    if (typeof value === 'string' && value !== '') return firstLine(value)
  }
  for (const value of Object.values(args)) {
    if (typeof value === 'string' && value !== '') return firstLine(value)
  }
  return ''
}

/**
 * Strip the workspace root from a workspace-rooted absolute path (display only).
 * @param text - candidate path text.
 * @param cwd - session workspace root; absent or empty leaves the text unchanged.
 * @returns the path relative to the workspace root, or unchanged when not rooted there.
 */
export function relativizeToCwd(text: string, cwd: string | undefined): string {
  if (cwd === undefined || cwd === '') return text
  const root = cwd.replace(/[/\\]+$/, '')
  if (text.startsWith(`${root}/`) || text.startsWith(`${root}\\`)) return text.slice(root.length + 1)
  return text
}

/** The running turn's `turn/start` time; null when the boundary is outside the window. */
export function runningTurnStartTime(timeline: ConversationTimelineSnapshot): number | null {
  const turn = currentOpenTurn(timeline)
  if (turn === null) return null
  return timeline.turns.get(turn)?.start?.time ?? null
}

/**
 * Derive the live activity label for the running turn from the newest running
 * chat nodes (the feed header's headline): the streaming tail names the phase
 * or tool in flight right now.
 * @param order - ordered visible chat node keys.
 * @param nodes - chat node store.
 * @param t - conversation locale seat for the label templates.
 * @returns the localized activity label.
 */
export function deriveActivityLabel(
  order: readonly string[],
  nodes: ActivityNodeStore,
  t: ChatViewSlotProps['t'],
): string {
  for (let i = order.length - 1; i >= 0; i--) {
    const key = order[i]
    if (key === undefined) continue
    const node = nodes.get(key)
    if (node === undefined) continue
    if (node.kind === 'assistant-step') {
      const data = node.data as { status: string; blocks: readonly { kind: string; text?: string; name?: string }[] }
      if (data.status === 'running') {
        const lastBlock = data.blocks[data.blocks.length - 1]
        if (lastBlock !== undefined) {
          if (lastBlock.kind === 'reasoning') return t('activity.thinkingNow')
          if (lastBlock.kind === 'text') return t('activity.respondingNow')
          if (lastBlock.kind === 'tool-call') return t('activity.callingTool', { tool: lastBlock.name ?? '' })
        }
        return t('activity.thinkingNow')
      }
    }
    if (node.kind === 'tool-call') {
      const root = (node.data as { root: ToolCallBlock }).root
      // A settled root (kind: 'tool-result') no longer names a live action;
      // keep walking so an older running node can still own the label.
      if (!('kind' in root)) {
        return t('activity.runningTool', { tool: (root as RunningToolCall).name })
      }
    }
  }
  return t('activity.working')
}

/**
 * Derive the open turn's step feed from the ordered visible chat nodes.
 * Assistant steps contribute a think row per reasoning span (the streaming
 * tail while running, the opening line once settled); tool-call roots
 * contribute one row each with their wire name, args summary, and lifecycle
 * state. Assistant narration is intentionally excluded — the transcript
 * streams it in place. Nodes outside the open turn are ignored.
 * @param order - ordered visible chat node keys.
 * @param nodes - chat node store.
 * @param turn - the open turn number (from {@link currentOpenTurn}); null yields no steps.
 * @param cwd - session workspace root for relativizing path summaries.
 * @returns the ordered step rows, oldest first.
 */
export function deriveTurnActivitySteps(
  order: readonly string[],
  nodes: ActivityNodeStore | ChatNodeStore,
  turn: number | null,
  cwd?: string,
): readonly TurnActivityStep[] {
  if (turn === null) return EMPTY_STEPS
  const steps: TurnActivityStep[] = []
  for (const key of order) {
    const node = nodes.get(key)
    if (node === undefined) continue
    const location = (node as { location?: { kind?: string; turn?: { turn?: number } } }).location
    const nodeTurn = (location?.kind === 'turn' || location?.kind === 'step')
      ? location.turn?.turn
      : undefined
    if (nodeTurn !== turn) continue
    if (node.kind === 'assistant-step') {
      const data = node.data as {
        status: string
        blocks: readonly { kind: string; text?: string }[]
      }
      const running = data.status === 'running'
      const lastBlock = data.blocks[data.blocks.length - 1]
      const reasoning = data.blocks.filter(block => block.kind === 'reasoning' && (block.text ?? '').trim() !== '')
      if (reasoning.length > 0) {
        const active = running && lastBlock?.kind === 'reasoning'
        const source = active ? reasoning[reasoning.length - 1]! : reasoning[0]!
        steps.push({
          key: `${key}:think`,
          kind: 'think',
          state: active ? 'running' : 'ok',
          textTail: active ? latestLine(source.text ?? '') : firstLine(source.text ?? ''),
        })
      }
      continue
    }
    if (node.kind === 'tool-call') {
      const root = (node.data as { root: ToolCallBlock }).root
      const settled = 'kind' in root
      const toolName = settled
        ? (root as ToolResultNode).call?.name ?? ''
        : (root as RunningToolCall).name
      const argsRaw = settled
        ? (root as ToolResultNode).call?.argsRaw ?? ''
        : (root as RunningToolCall).argsRaw
      const state: ActivityStepState = !settled
        ? 'running'
        : (root as ToolResultNode).error?.code === 'interrupted'
          ? 'stopped'
          : (root as ToolResultNode).isError ? 'error' : 'ok'
      steps.push({
        key,
        kind: 'tool',
        state,
        toolName,
        argSummary: relativizeToCwd(toolArgSummary(toolName, argsRaw), cwd),
      })
    }
  }
  return steps
}
