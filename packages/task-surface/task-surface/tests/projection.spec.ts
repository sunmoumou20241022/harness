import { describe, expect, it } from 'vitest'
import { CallId, createToolResultMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import { Context } from '@deepseek-ai/cordis'
import SessionStore from '@deepseek-ai/dsh-session'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import * as TaskSurface from '../src/index.ts'
import type { SessionEvent } from '@deepseek-ai/dsh-session'
import {
  applyTaskSurfaceEvent,
  applyTaskSurfaceProjection,
  emptyTaskSurfaceProjection,
  foldTaskSurface,
} from '../src/index.ts'

function model() {
  return {
    version: 1 as const,
    title: 'Review',
    sections: [{ id: 'summary', blocks: [{ kind: 'markdown' as const, text: 'Review this.' }] }],
    submit: { label: 'Submit' },
  }
}

function result(surfaceId = 'surface-1', callId = 'call-1'): SessionEvent {
  return {
    type: 'tool/result',
    seq: 0,
    time: 1,
    data: {
      turn: 0,
      step: 0,
      message: createToolResultMessage({
        callId: CallId(callId),
        content: [{ type: 'text', text: 'shown' }],
        isError: false,
      }),
      meta: { kind: 'dsh/task-surface', version: 1, surfaceId, model: model() },
    },
  }
}

function user(): SessionEvent {
  return {
    type: 'user/message',
    seq: 1,
    time: 2,
    data: createUserMessage({ content: [{ type: 'text', text: 'bypass' }], source: { kind: 'user' } }),
  }
}

function dismissed(surfaceId: string): SessionEvent {
  return {
    type: 'task-surface/dismissed',
    seq: 2,
    time: 3,
    data: { kind: 'task-surface/dismissed', version: 1, surfaceId, dismissalId: 'dismissal-1' },
  } as SessionEvent
}

describe('Task Surface projection', () => {
  it('opens from durable tool metadata and preserves state for unrelated events', () => {
    const empty = emptyTaskSurfaceProjection()
    const opened = applyTaskSurfaceProjection(empty, result())
    expect(opened).toEqual({ active: { callId: 'call-1', surfaceId: 'surface-1' } })
    expect(applyTaskSurfaceProjection(opened, { type: 'turn/start', seq: 1, time: 2, data: { turn: 1 } })).toBe(opened)
    expect(applyTaskSurfaceProjection(opened, result('surface-2', 'call-2'))).toBe(opened)
  })

  it('closes on ordinary user bypass and matching dismissal', () => {
    const opened = applyTaskSurfaceProjection(emptyTaskSurfaceProjection(), result())
    expect(applyTaskSurfaceProjection(opened, user())).toEqual({ active: null })
    expect(applyTaskSurfaceProjection(opened, dismissed('other'))).toBe(opened)
    expect(applyTaskSurfaceProjection(opened, dismissed('surface-1'))).toEqual({ active: null })
  })

  it('ignores malformed metadata in the tolerant projection', () => {
    const malformed = { ...result(), data: { ...result().data, meta: { kind: 'dsh/task-surface', version: 1, surfaceId: 'bad', model: {} } } } as SessionEvent
    const empty = emptyTaskSurfaceProjection()
    expect(applyTaskSurfaceProjection(empty, malformed)).toBe(empty)
  })

  it('registers the projection and removes it with the plugin fiber', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(SessionProjectionRegistry)
    const fiber = await ctx.plugin(TaskSurface)
    const session = ctx.sessions.create()
    const event = result()
    session.append('tool/result', event.data as never, { surfaceOp: 'append' })
    expect(ctx.sessionProjections.snapshot(session).values).toEqual({
      'task-surface': { active: { callId: 'call-1', surfaceId: 'surface-1' } },
    })
    await fiber.dispose()
    expect(ctx.sessionProjections.snapshot(session).values).toEqual({})
  })

  it('folds the active identity and strict replay rejects concurrent openings', () => {
    expect(foldTaskSurface([result(), dismissed('surface-1')])).toEqual({ active: null })
    const opened = applyTaskSurfaceEvent(emptyTaskSurfaceProjection(), result())
    expect(() => applyTaskSurfaceEvent(opened, result('surface-2', 'call-2'))).toThrow(/another occurrence/)
    expect(() => applyTaskSurfaceEvent(opened, dismissed('surface-2'))).toThrow(/must match/)
  })
})
