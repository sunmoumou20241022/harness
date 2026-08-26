import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { createUserMessage, MessageId } from '@deepseek-ai/dsh-llm'
import AgentLoop from '@deepseek-ai/dsh-agent-loop'
import { mountAgentLoopTestDependencies } from '@deepseek-ai/dsh-agent-loop-testkit'
import SessionProjectionRegistry from '@deepseek-ai/dsh-session-projection'
import { Session, SessionId, type SessionEvent, type UserMessage } from '@deepseek-ai/dsh-session'
import * as TaskContract from '../src/index.ts'
import {
  TaskContractId,
  firstTaskContractRequest,
  foldTaskContract,
} from '../src/index.ts'
import { applyTaskContractEvent, decodeTaskContract, emptyTaskContractFoldState } from '../src/fold.ts'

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

describe('task contract fold', () => {
  it('selects the earliest direct user request by durable splice sequence', () => {
    const session = Session.create(SessionId('task-fold-earliest'))
    const context = createUserMessage({
      content: [{ type: 'text', text: 'context' }],
      source: { kind: 'plugin', plugin: 'context' },
    })
    const first = user('first')
    const later = user('later')
    splice(session, [context, first])
    splice(session, [later])

    expect(firstTaskContractRequest(session.events)).toEqual({
      inboxEventSeq: 0,
      requestMessageId: first.id,
    })
    expect(foldTaskContract(session.events)).toBeNull()
  })

  it('accepts the earliest join and rejects a later direct request', () => {
    const session = Session.create(SessionId('task-fold-contract'))
    const first = user('first')
    const later = user('later')
    splice(session, [first])
    splice(session, [later])
    session.append('task/contract', {
      kind: 'task/contract',
      version: 1,
      task: {
        id: TaskContractId('task-00000000-0000-0000-0000-000000000001'),
        requestMessageId: first.id,
        inboxEventSeq: 0,
      },
    })

    expect(foldTaskContract(session.events)).toEqual({
      id: 'task-00000000-0000-0000-0000-000000000001',
      requestMessageId: first.id,
      inboxEventSeq: 0,
    })

    const invalid = Session.create(SessionId('task-fold-later'))
    splice(invalid, [first])
    splice(invalid, [later])
    expect(() => invalid.append('task/contract', {
      kind: 'task/contract',
      version: 1,
      task: {
        id: TaskContractId('task-00000000-0000-0000-0000-000000000002'),
        requestMessageId: later.id,
        inboxEventSeq: 1,
      },
    })).not.toThrow()
    expect(() => foldTaskContract(invalid.events)).toThrow(/earliest direct user inbox request/)
  })
})

describe('task contract decoding', () => {
  it('rejects malformed payloads and decodes the canonical event', () => {
    for (const value of [null, [], 1, { kind: 'other', version: 1, task: {} }]) {
      expect(decodeTaskContract(value)).toBeUndefined()
    }
    expect(() => decodeTaskContract({ kind: 'task/contract', version: 2, task: {} })).toThrow(/unsupported/)
    expect(() => decodeTaskContract({ kind: 'task/contract', version: 1, task: {}, extra: true })).toThrow(/exactly/)
    expect(() => decodeTaskContract({ kind: 'task/contract', version: 1 })).toThrow(/exactly/)
    for (const task of [null, [], 'task']) {
      expect(() => decodeTaskContract({ kind: 'task/contract', version: 1, task })).toThrow(/task contract task/)
    }
    const base = { kind: 'task/contract', version: 1, task: {
      id: 'task-00000000-0000-0000-0000-000000000001', requestMessageId: 'message-1', inboxEventSeq: 0,
    } }
    for (const task of [
      { ...base.task, id: 'bad' },
      { ...base.task, requestMessageId: '' },
      { ...base.task, requestMessageId: 1 },
      { ...base.task, inboxEventSeq: -1 },
      { ...base.task, inboxEventSeq: 1.5 },
      { ...base.task, inboxEventSeq: Number.MAX_SAFE_INTEGER + 1 },
      { ...base.task, inboxEventSeq: '0' },
    ]) {
      expect(() => decodeTaskContract({ ...base, task })).toThrow()
    }
    expect(decodeTaskContract(base)?.task).toEqual({
      id: base.task.id, requestMessageId: base.task.requestMessageId, inboxEventSeq: 0,
    })
  })
})


describe('task contract fold rejection paths', () => {
  const contract = (requestMessageId: MessageId, inboxEventSeq: number, id = 'task-00000000-0000-0000-0000-000000000010') => ({
    kind: 'task/contract' as const,
    version: 1 as const,
    task: { id: TaskContractId(id), requestMessageId, inboxEventSeq },
  })

  it('rejects invalid joins and handles empty and unrelated logs', () => {
    const empty = Session.create(SessionId('task-fold-empty'))
    expect(firstTaskContractRequest(empty.events)).toBeUndefined()
    expect(foldTaskContract(empty.events)).toBeNull()
    const plugin = createUserMessage({ content: [{ type: 'text', text: 'plugin' }], source: { kind: 'plugin', plugin: 'x' } })
    const session = Session.create(SessionId('task-fold-rejections'))
    splice(session, [plugin])
    session.append('task/contract', contract(plugin.id, 0))
    expect(() => foldTaskContract(session.events)).toThrow(/user source/)

    const missing = Session.create(SessionId('task-fold-missing'))
    missing.append('request/context', { provider: 'mock', model: 'mock' })
    missing.append('task/contract', contract(MessageId('missing'), 0))
    expect(() => foldTaskContract(missing.events)).toThrow(/missing inbox splice/)

    const noMessage = Session.create(SessionId('task-fold-no-message'))
    splice(noMessage, [user('present')])
    noMessage.append('task/contract', contract(MessageId('missing'), 0))
    expect(() => foldTaskContract(noMessage.events)).toThrow(/absent/)

    const first = user('first')
    const duplicate = Session.create(SessionId('task-fold-duplicate'))
    splice(duplicate, [first])
    duplicate.append('task/contract', contract(first.id, 0))
    duplicate.append('task/contract', contract(first.id, 0, 'task-00000000-0000-0000-0000-000000000011'))
    expect(() => foldTaskContract(duplicate.events)).toThrow(/only once/)

    const ordering = Session.create(SessionId('task-fold-ordering'))
    splice(ordering, [first])
    ordering.append('task/contract', contract(first.id, 1))
    expect(() => foldTaskContract(ordering.events)).toThrow(/precede/)
    expect(() => {
      applyTaskContractEvent(emptyTaskContractFoldState(), {
        type: 'task/contract',
        seq: 1,
        time: 1,
        data: { kind: 'other', version: 1, task: {} },
      } as SessionEvent)
    }).toThrow(/invalid kind/)
  })
})


describe('task contract projection', () => {
  it('keeps state for unrelated and malformed durable events', () => {
    const state = { id: 'task-00000000-0000-0000-0000-000000000012', requestMessageId: 'message-1', inboxEventSeq: 0 } as TaskContract.TaskContract
    const unrelated = { type: 'session/metadata', seq: 0, time: 0, data: { key: 'x', value: 'y' } } as SessionEvent
    expect(TaskContract.applyTaskContractProjection(state, unrelated)).toBe(state)

    const otherKind = {
      type: 'task/contract',
      seq: 1,
      time: 1,
      data: { kind: 'other', version: 1, task: {} },
    } as SessionEvent
    expect(TaskContract.applyTaskContractProjection(null, otherKind)).toBeNull()

    const malformed = {
      type: 'task/contract',
      seq: 1,
      time: 1,
      data: { kind: 'task/contract', version: 1, task: { id: 'bad' } },
    } as SessionEvent
    expect(TaskContract.applyTaskContractProjection(null, malformed)).toBeNull()
    expect(TaskContract.applyTaskContractProjection(state, malformed)).toBe(state)
  })
})

describe('task contract capture', () => {
  it('completes a missing contract when mounted after an agent already queued input', async () => {
    const ctx = new Context()
    await mountAgentLoopTestDependencies(ctx)
    await ctx.plugin(AgentLoop, { agents: [] })
    await ctx.plugin(SessionProjectionRegistry)
    const agent = ctx.agentLoop.create(SessionId('task-capture-existing'), {})
    agent.inject(user('historical'))

    await ctx.plugin(TaskContract)

    const contract = agent.session.events.find(event => event.type === 'task/contract')
    expect(contract?.type).toBe('task/contract')
    expect(ctx.sessionProjections.snapshot(agent.session).values['task-contract']).toEqual(
      contract?.type === 'task/contract' ? contract.data.task : null,
    )
  })

  it('captures the earliest durable request despite a reentrant inbox listener', async () => {
    const ctx = new Context()
    await mountAgentLoopTestDependencies(ctx)
    await ctx.plugin(AgentLoop, { agents: [] })
    await ctx.plugin(SessionProjectionRegistry)
    let reentered = false
    ctx.on('agent/inbox/inserted', ({ agent, message }) => {
      if (reentered || message.source.kind !== 'user') return
      reentered = true
      agent.inject(user('later'))
    })
    await ctx.plugin(TaskContract)
    const agent = ctx.agentLoop.create(SessionId('task-capture-reentrant'), {})
    const first = user('first')
    agent.inject(first)

    const contract = agent.session.events.find(event => event.type === 'task/contract')
    expect(contract?.type).toBe('task/contract')
    if (contract?.type !== 'task/contract') throw new Error('missing task contract')
    expect(contract.data.task.requestMessageId).toBe(first.id)
    expect(contract.data.task.inboxEventSeq).toBe(0)
    expect(ctx.sessionProjections.snapshot(agent.session).values['task-contract']).toEqual(contract.data.task)
  })
})
