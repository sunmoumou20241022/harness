// Task-anchor specs: the todo fold, the injection gate (which session states
// deserve an anchor at all), the compact renderer with line caps, and the
// pre-step injection pipeline — cadence, replacement, reject passthrough,
// and the fail-soft behavior around malformed session folds.

import { describe, expect, it } from 'vitest'
import { GOAL_CHANGE_VERSION } from '@deepseek-ai/dsh-goal'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import { apply } from '../src/index.ts'
import { deriveAnchorSnapshot, foldTodos, renderAnchorText } from '../src/runtime.ts'
import { assertAnchorText } from '../src/invariant.ts'
import type { TaskAnchorSnapshot } from '../src/types.ts'

let seq = 0

function goalCreate(objective: string, maxGoalRounds = 50): SessionEvent {
  seq += 1
  return {
    type: 'goal/change',
    seq,
    time: 0,
    data: {
      kind: 'goal/change',
      version: GOAL_CHANGE_VERSION,
      operation: 'create',
      goal: { id: 'goal-1', revision: 1, objective, phase: 'active', maxGoalRounds },
      roundsStarted: 0,
      createdAt: 0,
      updatedAt: 0,
    },
  } as never
}

function goalMutate(operation: 'pause' | 'block' | 'complete' | 'clear', overrides: Record<string, unknown> = {}): SessionEvent {
  seq += 1
  const revision = operation === 'clear' ? 2 : 2
  const base: Record<string, unknown> = {
    kind: 'goal/change',
    version: GOAL_CHANGE_VERSION,
    operation,
  }
  if (operation === 'clear') {
    Object.assign(base, { cleared: { id: 'goal-1', revision }, clearedAt: 1 })
  } else {
    const goal: Record<string, unknown> = {
      id: 'goal-1',
      revision,
      objective: 'Build the login flow',
      phase: operation === 'pause' ? 'paused' : operation === 'block' ? 'blocked' : 'complete',
      maxGoalRounds: 50,
    }
    if (operation === 'block') goal.blockedReason = { code: 'waiting-approval', message: 'Needs human approval' }
    Object.assign(base, { goal, roundsStarted: 0, createdAt: 0, updatedAt: 1 })
  }
  Object.assign(base, overrides)
  return { type: 'goal/change', seq, time: 0, data: base } as never
}

function todos(items: readonly { content: string; status: string }[]): SessionEvent {
  seq += 1
  return { type: 'todo/write', seq, time: 0, data: { todos: items } } as never
}

describe('task-anchor todo fold', () => {
  it('returns undefined before any todo write', () => {
    expect(foldTodos([goalCreate('x')])).toBeUndefined()
  })

  it('keeps only the latest whole list', () => {
    const events = [
      todos([{ content: 'a', status: 'pending' }]),
      todos([
        { content: 'b', status: 'in_progress' },
        { content: 'c', status: 'completed' },
      ]),
    ]
    expect(foldTodos(events)).toEqual([
      { content: 'b', status: 'in_progress' },
      { content: 'c', status: 'completed' },
    ])
  })

  it('rejects a malformed todo payload loudly', () => {
    const bad = { type: 'todo/write', seq: 1, time: 0, data: { todos: 'nope' } } as never as SessionEvent
    expect(() => foldTodos([bad])).toThrow('todos array')
  })
})

describe('task-anchor injection gate', () => {
  it('stays quiet with no goal and no todos', () => {
    expect(deriveAnchorSnapshot([])).toBeUndefined()
  })

  it('stays quiet for a fresh goal with nothing open yet', () => {
    expect(deriveAnchorSnapshot([goalCreate('Build the login flow')])).toBeUndefined()
  })

  it('anchors an active goal with open todos', () => {
    const snapshot = deriveAnchorSnapshot([
      goalCreate('Build the login flow'),
      todos([{ content: 'Write the form', status: 'in_progress' }]),
    ])
    expect(snapshot?.goal?.objective).toBe('Build the login flow')
    expect(snapshot?.goal?.roundsStarted).toBe(0)
    expect(snapshot?.todos).toEqual([{ content: 'Write the form', status: 'in_progress' }])
  })

  it('anchors open todos even without any goal', () => {
    const snapshot = deriveAnchorSnapshot([
      todos([{ content: 'Write the form', status: 'pending' }]),
    ])
    expect(snapshot?.goal).toBeUndefined()
    expect(snapshot?.todos).toHaveLength(1)
  })

  it('carries the blocked reason for a blocked goal', () => {
    const snapshot = deriveAnchorSnapshot([
      goalCreate('Build the login flow'),
      goalMutate('block'),
    ])
    expect(snapshot?.goal?.phase).toBe('blocked')
    expect(snapshot?.goal?.blockedReason).toBe('Needs human approval')
  })

  it('drops the goal line once complete but keeps open todos', () => {
    const snapshot = deriveAnchorSnapshot([
      goalCreate('Build the login flow'),
      todos([{ content: 'Add tests', status: 'pending' }]),
      goalMutate('complete'),
    ])
    expect(snapshot?.goal).toBeUndefined()
    expect(snapshot?.todos?.[0]?.content).toBe('Add tests')
  })

  it('stays quiet once complete with everything done', () => {
    const snapshot = deriveAnchorSnapshot([
      goalCreate('Build the login flow'),
      todos([{ content: 'Add tests', status: 'completed' }]),
      goalMutate('complete'),
    ])
    expect(snapshot).toBeUndefined()
  })

  it('stays quiet after the goal is cleared', () => {
    const snapshot = deriveAnchorSnapshot([
      goalCreate('Build the login flow'),
      goalMutate('clear'),
    ])
    expect(snapshot).toBeUndefined()
  })
})

describe('task-anchor renderer', () => {
  const config = { injectEverySteps: 1, maxTodoLines: 6, reminder: true }

  const baseSnapshot: TaskAnchorSnapshot = {
    goal: {
      objective: 'Build the login flow',
      phase: 'active',
      roundsStarted: 3,
      maxGoalRounds: 50,
    },
    todos: [
      { content: 'Write the form', status: 'completed' },
      { content: 'Fix token refresh', status: 'in_progress' },
      { content: 'Add e2e tests', status: 'pending' },
      { content: 'Update docs', status: 'pending' },
    ],
  }

  it('renders objective, counters, and both todo groups', () => {
    const text = renderAnchorText(baseSnapshot, config)
    expect(text).toContain('[Task Anchor]')
    expect(text).toContain('Objective: Build the login flow (round 3/50)')
    expect(text).toContain('Todos: 1 done, 1 active, 2 pending')
    expect(text).toContain('Now:')
    expect(text).toContain('- Fix token refresh')
    expect(text).toContain('Next:')
    expect(text).toContain('- Add e2e tests')
    expect(text).toContain('- Update docs')
    expect(text).toContain('re-read the objective')
  })

  it('marks paused and blocked goals with a phase suffix', () => {
    const paused = renderAnchorText({ ...baseSnapshot, goal: { ...baseSnapshot.goal!, phase: 'paused' } }, config)
    expect(paused).toContain('(paused)')
    const blocked = renderAnchorText({
      ...baseSnapshot,
      goal: { ...baseSnapshot.goal!, phase: 'blocked', blockedReason: 'Needs human approval' },
    }, config)
    expect(blocked).toContain('(blocked: Needs human approval)')
  })

  it('caps todo lines per group with an overflow marker', () => {
    const many: TaskAnchorSnapshot = {
      todos: Array.from({ length: 8 }, (_, i) => ({ content: `task ${String(i)}`, status: 'pending' })),
    }
    const text = renderAnchorText(many, { ...config, maxTodoLines: 4 })
    expect(text).toContain('- task 3')
    expect(text).not.toContain('- task 4\n')
    expect(text).toContain('(+4 more)')
  })

  it('omits the reminder line when disabled', () => {
    const text = renderAnchorText(baseSnapshot, { ...config, reminder: false })
    expect(text).not.toContain('re-read the objective')
  })

  it('satisfies the anchor text invariant', () => {
    expect(() => assertAnchorText(renderAnchorText(baseSnapshot, config))).not.toThrow()
  })
})

describe('task-anchor pre-step pipeline', () => {
  interface FakeInbox {
    nextStep: { id: string; source: { kind: string } }[]
    prepended: { id: string; source: { kind: string } }[]
    remove(id: string): boolean
    prepend(target: string, message: { id: string; source: { kind: string } }): void
  }

  function makeAgent(events: readonly SessionEvent[]): { agent: unknown; inbox: FakeInbox } {
    const inbox: FakeInbox = {
      nextStep: [],
      prepended: [],
      remove(id) {
        const index = inbox.nextStep.findIndex(message => message.id === id)
        if (index < 0) return false
        inbox.nextStep.splice(index, 1)
        return true
      },
      prepend(_target, message) {
        inbox.nextStep.unshift(message)
        inbox.prepended.push(message)
      },
    }
    const agent = { session: { events }, inbox }
    return { agent, inbox }
  }

  function makeCtx(): {
    ctx: unknown
    listeners: ((payload: { agent: unknown; signal: AbortSignal }, next: () => Promise<unknown>) => Promise<unknown>)[]
    warnings: string[]
  } {
    const listeners: ((payload: { agent: unknown; signal: AbortSignal }, next: () => Promise<unknown>) => Promise<unknown>)[] = []
    const warnings: string[] = []
    const ctx = {
      on(_event: string, listener: (payload: { agent: unknown; signal: AbortSignal }, next: () => Promise<unknown>) => Promise<unknown>) {
        listeners.push(listener)
      },
      logger: { warn(message: string) { warnings.push(message) } },
    }
    return { ctx, listeners, warnings }
  }

  const allowDecision = { kind: 'allow' }
  async function runStep(listener: (payload: { agent: unknown; signal: AbortSignal }, next: () => Promise<unknown>) => Promise<unknown>, agent: unknown): Promise<unknown> {
    return listener({ agent, signal: new AbortController().signal }, async () => allowDecision)
  }

  it('injects one anchor per step and replaces the unconsumed previous one', async () => {
    const { ctx, listeners } = makeCtx()
    apply(ctx as never, {})
    const { agent, inbox } = makeAgent([
      goalCreate('Build the login flow'),
      todos([{ content: 'Fix token refresh', status: 'in_progress' }]),
    ])
    const listener = listeners[0]!
    await runStep(listener, agent)
    expect(inbox.prepended).toHaveLength(1)
    expect(inbox.nextStep[0]?.source.kind).toBe('task-anchor')

    // Simulate the claim consuming it, then a second step injects fresh.
    inbox.nextStep.length = 0
    await runStep(listener, agent)
    expect(inbox.prepended).toHaveLength(2)

    // An unconsumed anchor (step rejected after injection) is replaced, not stacked.
    await runStep(listener, agent)
    expect(inbox.nextStep.filter(message => message.source.kind === 'task-anchor')).toHaveLength(1)
  })

  it('throttles injection to the configured cadence', async () => {
    const { ctx, listeners } = makeCtx()
    apply(ctx as never, { injectEverySteps: 3 })
    const { agent, inbox } = makeAgent([
      goalCreate('Build the login flow'),
      todos([{ content: 'Fix token refresh', status: 'in_progress' }]),
    ])
    const listener = listeners[0]!
    await runStep(listener, agent)
    await runStep(listener, agent)
    expect(inbox.prepended).toHaveLength(0)
    await runStep(listener, agent)
    expect(inbox.prepended).toHaveLength(1)
  })

  it('passes reject decisions through untouched', async () => {
    const { ctx, listeners } = makeCtx()
    apply(ctx as never, {})
    const { agent, inbox } = makeAgent([
      goalCreate('Build the login flow'),
      todos([{ content: 'Fix token refresh', status: 'in_progress' }]),
    ])
    const listener = listeners[0]!
    const reject = { kind: 'reject', reason: 'stalled' }
    const result = await listener({ agent, signal: new AbortController().signal }, async () => reject)
    expect(result).toBe(reject)
    expect(inbox.prepended).toHaveLength(0)
  })

  it('stays quiet when nothing is worth anchoring', async () => {
    const { ctx, listeners } = makeCtx()
    apply(ctx as never, {})
    const { agent, inbox } = makeAgent([goalCreate('Build the login flow')])
    await runStep(listeners[0]!, agent)
    expect(inbox.prepended).toHaveLength(0)
  })

  it('skips injection with a warning when the fold fails', async () => {
    const { ctx, listeners, warnings } = makeCtx()
    apply(ctx as never, {})
    const bad = { type: 'goal/change', seq: 1, time: 0, data: { kind: 'other' } } as never as SessionEvent
    const { agent, inbox } = makeAgent([bad])
    const decision = await runStep(listeners[0]!, agent)
    expect(decision).toBe(allowDecision)
    expect(inbox.prepended).toHaveLength(0)
    expect(warnings.join('\n')).toContain('task-anchor')
  })
})
