// @vitest-environment jsdom
// turn-activity derivation: the running turn's step feed and activity label
// are pure functions over the ordered chat nodes — these specs pin the phase
// classification (think/tool), lifecycle states, args summaries with
// cwd relativization, open-turn scoping, and the localized header labels.
// jsdom because the shared makeTranslate helper's module graph touches window.

import { describe, expect, it } from 'vitest'
import type {
  ConversationTimelineSnapshot, RunningToolCall, ToolResultNode, TurnLocation,
} from '@deepseek-ai/dsh-client-runtime/client'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { zh } from '../src/client/locales.ts'
import {
  currentOpenTurn, deriveActivityLabel, deriveTurnActivitySteps, relativizeToCwd,
  runningTurnStartTime, toolArgSummary,
} from '../src/client/chat/turn-activity.ts'

const t = makeTranslate(zh)

function turnLocation(turn: number, status: 'open' | 'closed', start?: number): TurnLocation {
  return {
    turn,
    status,
    steps: [],
    data: new Map(),
    ...start === undefined ? {} : { start: { type: 'turn/start', seq: 1, time: start, turn } as never },
    ...status === 'closed' ? { end: { type: 'turn/end', seq: 9, time: 9_000, turn, reason: 'completed' } as never } : {},
  } as TurnLocation
}

function timeline(over: Record<number, { status: 'open' | 'closed'; start?: number }>): ConversationTimelineSnapshot {
  const turns = new Map<number, TurnLocation>()
  for (const [turn, spec] of Object.entries(over)) {
    turns.set(Number(turn), turnLocation(Number(turn), spec.status, spec.start))
  }
  return { turnOrder: Object.keys(over).map(Number), turns } as ConversationTimelineSnapshot
}

interface TestNode {
  kind: string
  data: unknown
  location: unknown
}

function storeOf(nodes: Record<string, TestNode>): { get(key: string): TestNode | undefined } {
  return { get: key => nodes[key] }
}

const assistantNode = (turn: number, data: object): TestNode => ({
  kind: 'assistant-step',
  data,
  location: { kind: 'step', turn: { turn }, step: { step: 1, status: 'open' } },
})

const toolNode = (turn: number, root: RunningToolCall | ToolResultNode): TestNode => ({
  kind: 'tool-call',
  data: { root },
  location: { kind: 'step', turn: { turn }, step: { step: 1, status: 'open' } },
})

const running = (name: string, argsRaw: string): RunningToolCall => ({
  callId: `c-${name}`, name, argsRaw, turn: 2, step: 1, time: 0, callView: null, subCalls: [],
})

const settled = (name: string, argsRaw: string, over: Partial<ToolResultNode> = {}): ToolResultNode => ({
  kind: 'tool-result', seq: 10, time: 10_000, callId: `c-${name}`, call: { name, argsRaw },
  callTime: 9_500, content: [], isError: false, callView: null, resultView: null, subCalls: [],
  ...over,
})

describe('currentOpenTurn', () => {
  it('returns the newest open turn', () => {
    expect(currentOpenTurn(timeline({ 1: { status: 'closed' }, 2: { status: 'open' }, 3: { status: 'closed' } }))).toBe(2)
  })

  it('returns null when every turn has closed', () => {
    expect(currentOpenTurn(timeline({ 1: { status: 'closed' } }))).toBeNull()
  })

  it('runningTurnStartTime reads the open turn start', () => {
    expect(runningTurnStartTime(timeline({ 1: { status: 'closed' }, 2: { status: 'open', start: 5_000 } }))).toBe(5_000)
    expect(runningTurnStartTime(timeline({ 2: { status: 'open' } }))).toBeNull()
  })
})

describe('toolArgSummary', () => {
  it('prefers the family key: shell description over command', () => {
    expect(toolArgSummary('bash', '{"command":"ls","description":"list files"}')).toBe('list files')
    expect(toolArgSummary('bash', '{"command":"ls"}')).toBe('ls')
  })

  it('reads file paths for file tools and queries for searches', () => {
    expect(toolArgSummary('read', '{"path":"/a/b.ts"}')).toBe('/a/b.ts')
    expect(toolArgSummary('edit', '{"file_path":"/a/b.ts","old":"x"}')).toBe('/a/b.ts')
    expect(toolArgSummary('grep', '{"pattern":"TurnActivity","path":"/a"}')).toBe('TurnActivity')
    expect(toolArgSummary('web_search', '{"query":"agent harness"}')).toBe('agent harness')
  })

  it('falls back to the first string argument, then the raw first line', () => {
    expect(toolArgSummary('memory_write', '{"tier":"global","title":"x"}')).toBe('global')
    expect(toolArgSummary('other', 'not json\nsecond line')).toBe('not json')
    expect(toolArgSummary('bash', '')).toBe('')
  })
})

describe('relativizeToCwd', () => {
  it('strips the workspace root prefix only', () => {
    expect(relativizeToCwd('/root/pkg/a.ts', '/root')).toBe('pkg/a.ts')
    expect(relativizeToCwd('/elsewhere/a.ts', '/root')).toBe('/elsewhere/a.ts')
    expect(relativizeToCwd('/rootpkg/a.ts', '/root')).toBe('/rootpkg/a.ts')
    expect(relativizeToCwd('/root/a.ts', undefined)).toBe('/root/a.ts')
  })
})

describe('deriveTurnActivitySteps', () => {
  it('a reasoning span settles once narration takes over the streaming tail', () => {
    const nodes = storeOf({
      a: assistantNode(2, {
        status: 'running', turn: 2, step: 1,
        blocks: [
          { kind: 'reasoning', text: 'first thought\nsecond thought' },
          { kind: 'text', text: 'streaming answer' },
        ],
      }),
    })
    // Narration is never a feed row (the transcript streams it); the reasoning
    // span reads as settled the moment text becomes the tail.
    expect(deriveTurnActivitySteps(['a'], nodes, 2)).toEqual([
      { key: 'a:think', kind: 'think', state: 'ok', textTail: 'first thought' },
    ])
  })

  it('streams the latest reasoning line while reasoning is the tail', () => {
    const nodes = storeOf({
      a: assistantNode(2, {
        status: 'running', turn: 2, step: 1,
        blocks: [{ kind: 'reasoning', text: 'look at ChatView\nnow checking the CSS' }],
      }),
    })
    expect(deriveTurnActivitySteps(['a'], nodes, 2)).toEqual([
      { key: 'a:think', kind: 'think', state: 'running', textTail: 'now checking the CSS' },
    ])
  })

  it('marks a settled assistant step\'s reasoning done with its opening line', () => {
    const nodes = storeOf({
      a: assistantNode(2, {
        status: 'settled', turn: 2, step: 1,
        blocks: [
          { kind: 'reasoning', text: 'opening line\nmore' },
          { kind: 'text', text: 'final answer line one\nline two' },
        ],
      }),
    })
    expect(deriveTurnActivitySteps(['a'], nodes, 2)).toEqual([
      { key: 'a:think', kind: 'think', state: 'ok', textTail: 'opening line' },
    ])
  })

  it('maps tool lifecycles onto step states with cwd-relativized summaries', () => {
    const nodes = storeOf({
      r: toolNode(2, running('bash', '{"command":"npm test"}')),
      ok: toolNode(2, settled('read', `{"path":"/root/pkg/a.ts"}`)),
      bad: toolNode(2, settled('edit', '{"path":"/root/pkg/a.ts"}', { isError: true })),
      stopped: toolNode(2, settled('bash', '{"command":"kill"}', { error: { name: 'e', code: 'interrupted' } })),
    })
    expect(deriveTurnActivitySteps(['r', 'ok', 'bad', 'stopped'], nodes, 2, '/root')).toEqual([
      { key: 'r', kind: 'tool', state: 'running', toolName: 'bash', argSummary: 'npm test' },
      { key: 'ok', kind: 'tool', state: 'ok', toolName: 'read', argSummary: 'pkg/a.ts' },
      { key: 'bad', kind: 'tool', state: 'error', toolName: 'edit', argSummary: 'pkg/a.ts' },
      { key: 'stopped', kind: 'tool', state: 'stopped', toolName: 'bash', argSummary: 'kill' },
    ])
  })

  it('ignores nodes outside the open turn', () => {
    const nodes = storeOf({
      old: assistantNode(1, { status: 'settled', turn: 1, step: 1, blocks: [{ kind: 'text', text: 'old' }] }),
      now: toolNode(2, running('grep', '{"pattern":"x"}')),
    })
    expect(deriveTurnActivitySteps(['old', 'now'], nodes, 2)).toEqual([
      { key: 'now', kind: 'tool', state: 'running', toolName: 'grep', argSummary: 'x' },
    ])
    // And nothing at all when no turn is open.
    expect(deriveTurnActivitySteps(['old', 'now'], nodes, null)).toEqual([])
  })
})

describe('deriveActivityLabel', () => {
  const runningAssistant = (blocks: object[]): TestNode =>
    assistantNode(2, { status: 'running', turn: 2, step: 1, blocks })

  it('follows the streaming tail through the assistant phases', () => {
    expect(deriveActivityLabel(['a'], storeOf({ a: runningAssistant([{ kind: 'reasoning', text: 'x' }]) }), t)).toBe('思考中…')
    expect(deriveActivityLabel(['a'], storeOf({ a: runningAssistant([{ kind: 'text', text: 'x' }]) }), t)).toBe('回复中…')
    expect(deriveActivityLabel(['a'], storeOf({ a: runningAssistant([{ kind: 'tool-call', name: 'bash' }]) }), t)).toBe('调用 bash…')
    expect(deriveActivityLabel(['a'], storeOf({ a: runningAssistant([]) }), t)).toBe('思考中…')
  })

  it('names a running tool node and skips settled ones', () => {
    const nodes = storeOf({
      done: toolNode(2, settled('bash', '{"command":"x"}')),
      live: toolNode(2, running('grep', '{"pattern":"y"}')),
    })
    expect(deriveActivityLabel(['done', 'live'], nodes, t)).toBe('执行 grep…')
  })

  it('falls back to the working label', () => {
    expect(deriveActivityLabel([], storeOf({}), t)).toBe('处理中…')
    const nodes = storeOf({ u: { kind: 'user', data: { seq: 1 }, location: { kind: 'session' } } })
    expect(deriveActivityLabel(['u'], nodes, t)).toBe('处理中…')
  })
})
