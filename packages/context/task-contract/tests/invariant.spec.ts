import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import InvariantRegistry, { InvariantError } from '@deepseek-ai/dsh-invariants'
import SessionStore, { Session, SessionId, type UserMessage } from '@deepseek-ai/dsh-session'
import * as TaskContractInvariant from '../src/invariant.ts'
import { TaskContractId } from '../src/index.ts'
import { createUserMessage, MessageId } from '@deepseek-ai/dsh-llm'

function user(text: string) {
  return createUserMessage({
    content: [{ type: 'text', text }],
    source: { kind: 'user' },
  })
}

function splice(session: Session, inserted: UserMessage[]): void {
  session.append('agent/inbox/spliced', {
    target: 'next-turn',
    start: 0,
    inserted,
  })
}

describe('task contract invariant', () => {
  it('rejects a contract that does not join the earliest inbox request', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(InvariantRegistry, { enabled: true })
    const invariantFiber = await ctx.plugin(TaskContractInvariant)
    const session = ctx.sessions.create(SessionId('task-invariant-later'))
    const first = user('first')
    const later = user('later')
    splice(session, [first])
    splice(session, [later])

    expect(() => session.append('task/contract', {
      kind: 'task/contract',
      version: 1,
      task: {
        id: TaskContractId('task-00000000-0000-0000-0000-000000000003'),
        requestMessageId: later.id,
        inboxEventSeq: 1,
      },
    })).toThrow(expect.objectContaining<Partial<InvariantError>>({
      code: 'INVARIANT',
      packageName: '@deepseek-ai/dsh-task-contract',
    }))
    expect(session.seq).toBe(2)
    await invariantFiber.dispose()
  })

  it('rejects an invalid historical task contract during eager installation seeding', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    const historical = ctx.sessions.create(SessionId('task-invariant-invalid-historical'))
    const first = user('historical')
    splice(historical, [first])
    historical.append('task/contract', {
      kind: 'task/contract',
      version: 1,
      task: {
        id: TaskContractId('task-00000000-0000-0000-0000-000000000015'),
        requestMessageId: MessageId('missing'),
        inboxEventSeq: 0,
      },
    })
    await ctx.plugin(InvariantRegistry, { enabled: true })

    await expect(ctx.plugin(TaskContractInvariant).then(() => undefined)).rejects.toThrow(
      expect.objectContaining<Partial<InvariantError>>({
        code: 'INVARIANT',
        packageName: '@deepseek-ai/dsh-task-contract',
      }),
    )
  })

  it('falls back to seeding an entered session before it is announced', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    await ctx.plugin(InvariantRegistry, { enabled: true })
    const invariantFiber = await ctx.plugin(TaskContractInvariant)

    const session = ctx.sessions.prepare(SessionId('task-invariant-unannounced'))
    const first = user('before announcement')
    splice(session, [first])
    const detach = ctx.sessions.enter(session)
    try {
      expect(() => session.append('task/contract', {
        kind: 'task/contract',
        version: 1,
        task: {
          id: TaskContractId('task-00000000-0000-0000-0000-000000000016'),
          requestMessageId: first.id,
          inboxEventSeq: 0,
        },
      })).not.toThrow()
      expect(session.seq).toBe(2)
      ctx.sessions.announce(session)
    } finally {
      detach()
      await invariantFiber.dispose()
    }
  })

  it('seeds historical sessions and validates newly created sessions', async () => {
    const ctx = new Context()
    await ctx.plugin(SessionStore)
    const historical = ctx.sessions.create(SessionId('task-invariant-historical'))
    const first = user('historical')
    splice(historical, [first])
    await ctx.plugin(InvariantRegistry, { enabled: true })
    const invariantFiber = await ctx.plugin(TaskContractInvariant)
    expect(() => historical.append('task/contract', {
      kind: 'task/contract',
      version: 1,
      task: {
        id: TaskContractId('task-00000000-0000-0000-0000-000000000013'),
        requestMessageId: first.id,
        inboxEventSeq: 0,
      },
    })).not.toThrow()

    const created = ctx.sessions.create(SessionId('task-invariant-created'))
    expect(() => created.append('task/contract', {
      kind: 'task/contract',
      version: 1,
      task: {
        id: TaskContractId('task-00000000-0000-0000-0000-000000000014'),
        requestMessageId: MessageId('missing'),
        inboxEventSeq: 0,
      },
    })).toThrow(/must precede/)
    expect(created.seq).toBe(0)
    await invariantFiber.dispose()
  })
})
