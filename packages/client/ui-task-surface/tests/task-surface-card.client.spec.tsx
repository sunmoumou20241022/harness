// @vitest-environment jsdom
/**
 * Task Surface card: block rendering over decoded presentation meta, the
 * required-field submit gate, the submit verb's success/failure phases, and
 * malformed-meta degradation — then plugin registration (keyed toolview seat,
 * dictionaries, injected per-session prompt verb) with fiber-teardown removal
 * (HMR safety) against a real SlotRegistry.
 */
import { Context } from '@deepseek-ai/cordis'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SessionId } from '@deepseek-ai/dsh-client-runtime/client'
import { SlotRegistry } from '@deepseek-ai/dsh-client-runtime/client'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import type { ToolResultNode } from '@deepseek-ai/dsh-client-runtime/client'
import type {
  TaskSurfaceModelV1, TaskSurfacePresentationMeta,
} from '@deepseek-ai/dsh-task-surface/client'
import { apply, inject } from '../src/client/index.ts'
import { NS, en, zh } from '../src/client/locales.ts'
import { TaskSurfaceCard } from '../src/client/TaskSurfaceCard.tsx'

const t = makeTranslate(zh, commonZh)

afterEach(cleanup)

const MODEL: TaskSurfaceModelV1 = {
  version: 1,
  title: '部署确认',
  description: '确认发布参数',
  sections: [
    {
      id: 'overview', title: '概览', layout: { kind: 'stack' },
      blocks: [
        { kind: 'markdown', text: '**v1.2.3** 就绪' },
        { kind: 'metrics', items: [{ label: '用例', value: '128', detail: '全部通过' }] },
      ],
    },
    {
      id: 'detail', title: '明细',
      blocks: [
        {
          kind: 'table',
          columns: [{ id: 'k', label: '键' }, { id: 'v', label: '值' }],
          rows: [{ k: 'env', v: 'prod' }],
        },
        { kind: 'diff', path: 'a.txt', before: 'old', after: 'new' },
        { kind: 'notice', tone: 'warning', text: '注意回滚窗口' },
      ],
    },
  ],
  fields: [
    { kind: 'text', id: 'reason', label: '确认原因', required: true },
    { kind: 'choice', id: 'region', label: '区域', options: [{ id: 'bj', label: '北京' }, { id: 'sh', label: '上海' }] },
    { kind: 'multi-choice', id: 'guards', label: '护栏', options: [{ id: 'canary', label: '金丝雀' }] },
    { kind: 'toggle', id: 'notify', label: '通知群', initial: true },
    {
      kind: 'order', id: 'steps', label: '步骤顺序',
      options: [{ id: 'build', label: '构建' }, { id: 'deploy', label: '部署' }],
      initial: ['deploy', 'build'],
    },
  ],
  submit: { label: '提交发布' },
}

const META: TaskSurfacePresentationMeta = {
  kind: 'dsh/task-surface', version: 1, surfaceId: 'ts-1' as never, model: MODEL,
}

const resultNode = (meta: unknown): ToolResultNode => ({
  kind: 'tool-result', seq: 10, time: 2_000, callTime: 1_000, callId: 'c1',
  call: { name: 'deploy', argsRaw: '{}' },
  content: [], isError: false, meta, callView: null, resultView: null, subCalls: [],
})

type CardProps = Parameters<typeof TaskSurfaceCard>[0]

function cardProps(block: unknown, submitPrompt: CardProps['submitPrompt']): CardProps {
  return { callId: 'c1', toolName: 'deploy', block, openFile: vi.fn(), sessionId: 's1', useSessions: () => undefined, t, submitPrompt } as unknown as CardProps
}

const okSubmit = vi.fn(() => Promise.resolve({ ok: true as const }))

describe('TaskSurfaceCard rendering', () => {
  it('renders every declared block kind and the field editors from initial values', () => {
    const { container } = render(<TaskSurfaceCard {...cardProps(resultNode(META), okSubmit)} />)
    expect(screen.getByText('部署确认')).toBeTruthy()
    expect(screen.getByText('确认发布参数')).toBeTruthy()
    expect(container.textContent).toContain('v1.2.3')
    expect(container.textContent).toContain('128')
    expect(screen.getByText('prod')).toBeTruthy()
    expect(container.textContent).toContain('a.txt')
    expect(screen.getByText('注意回滚窗口')).toBeTruthy()
    // Initial-driven drafts: toggle checked, order list rendered in declared order.
    const notify = screen.getByLabelText('通知群') as HTMLInputElement
    expect(notify.checked).toBe(true)
    expect(screen.getByText('部署')).toBeTruthy()
    expect(screen.getByText('构建')).toBeTruthy()
  })

  it('degrades to the unavailable face on malformed surface metadata', () => {
    render(<TaskSurfaceCard {...cardProps(resultNode({ kind: 'dsh/task-surface', junk: true }), okSubmit)} />)
    expect(screen.getByText(zh['card.unavailable'])).toBeTruthy()
  })

  it('degrades to the unavailable face when no surface meta is present', () => {
    render(<TaskSurfaceCard {...cardProps(resultNode(undefined), okSubmit)} />)
    expect(screen.getByText(zh['card.unavailable'])).toBeTruthy()
  })
})

describe('TaskSurfaceCard submission', () => {
  it('gates the submit button on required text fields and posts one formatted message', async () => {
    const submitPrompt = vi.fn((_text: string) => Promise.resolve({ ok: true as const }))
    render(<TaskSurfaceCard {...cardProps(resultNode(META), submitPrompt)} />)
    const button = screen.getByRole('button', { name: '提交发布' }) as HTMLButtonElement
    expect(button.disabled).toBe(true)
    fireEvent.change(screen.getByLabelText(/确认原因/), { target: { value: '因为' } })
    expect(button.disabled).toBe(false)
    fireEvent.click(button)
    await waitFor(() => { expect(submitPrompt).toHaveBeenCalledTimes(1) })
    const text = submitPrompt.mock.calls[0]?.[0] as string
    expect(text.startsWith('部署确认:')).toBe(true)
    expect(text).toContain('- 确认原因: 因为')
    await waitFor(() => { expect(screen.getByText(zh['card.state.submitted'])).toBeTruthy() })
    // The fields disappear after acceptance; the transcript carries the message.
    expect(screen.queryByLabelText(/确认原因/)).toBeNull()
  })

  it('returns to the editable phase and shows the failure when the verb declines', async () => {
    const submitPrompt = vi.fn(() => Promise.resolve({ ok: false as const, message: '队列已满' }))
    render(<TaskSurfaceCard {...cardProps(resultNode(META), submitPrompt)} />)
    fireEvent.change(screen.getByLabelText(/确认原因/), { target: { value: '因为' } })
    fireEvent.click(screen.getByRole('button', { name: '提交发布' }))
    await waitFor(() => { expect(screen.getByText(/队列已满/)).toBeTruthy() })
    expect(screen.getByRole('button', { name: '提交发布' })).toHaveProperty('disabled', false)
  })

  it('carries toggle, choice, multi-choice, and order edits into the formatted text', async () => {
    const submitPrompt = vi.fn((_text: string) => Promise.resolve({ ok: true as const }))
    render(<TaskSurfaceCard {...cardProps(resultNode(META), submitPrompt)} />)
    fireEvent.change(screen.getByLabelText(/确认原因/), { target: { value: 'ok' } })
    fireEvent.change(screen.getByLabelText('区域'), { target: { value: 'bj' } })
    fireEvent.click(screen.getByLabelText('通知群'))
    fireEvent.click(screen.getByLabelText('金丝雀'))
    // Move 构建 above 部署.
    const upButtons = screen.getAllByRole('button', { name: zh['field.order.up'] })
    fireEvent.click(upButtons[upButtons.length - 1] ?? document.body)
    fireEvent.click(screen.getByRole('button', { name: '提交发布' }))
    await waitFor(() => { expect(submitPrompt).toHaveBeenCalled() })
    const text = submitPrompt.mock.calls[0]?.[0] as string
    expect(text).toContain('- 区域: 北京')
    expect(text).toContain('- 护栏: 金丝雀')
    expect(text).toContain('- 通知群: false')
    expect(text).toContain('- 步骤顺序: 构建, 部署')
  })
})

const sid = (id: string): SessionId => id as SessionId

/** Real registries + fake services; returns the booted context, its plugin fiber, and slots. */
async function bench(binding?: (id: SessionId) => unknown) {
  const ctx = new Context()
  ctx.provide('sessions', { binding: binding ?? (() => undefined) })
  const capture = { dictionaries: [] as Array<{ namespace: string; dictionaries: unknown }>, localeDisposed: false }
  ctx.provide('locale', {
    register(namespace: string, dictionaries: unknown) {
      capture.dictionaries.push({ namespace, dictionaries })
      return () => { capture.localeDisposed = true }
    },
    bind: () => (key: string) => key,
  })
  const slots = new SlotRegistry(ctx)
  slots.register({
    name: 'root',
    children: { 'tool.call.toolview': { kind: 'keyed', scope: 'session' } },
  } as never, () => null)
  const fiber = ctx.plugin({ inject: [...inject], apply })
  await fiber.await()
  return { ctx, fiber, slots, capture }
}

/** The registered entry's inject face, invoked for one session id. */
function injectedFace(slots: SlotRegistry): unknown {
  const entry = slots.entriesOfSlot('tool.call.toolview')[0]
  return (entry?.inject as unknown as (id: SessionId) => unknown)(sid('s1'))
}

describe('apply registration', () => {
  it('declares the services it binds', () => {
    expect(inject).toEqual(['slots', 'sessions', 'locale'])
  })

  it('registers the keyed toolview seat and the task-surface dictionaries', async () => {
    const { slots, capture } = await bench()
    const entry = slots.entriesOfSlot('tool.call.toolview')[0]
    expect(entry?.options.key).toBe('dsh/task-surface')
    expect(entry?.component).toBe(TaskSurfaceCard)
    expect(entry?.locale).toBe(NS)
    expect(capture.dictionaries).toEqual([{ namespace: NS, dictionaries: { zh, en } }])
  })

  it('injects a per-session submit verb that posts through the bound session', async () => {
    const prompt = vi.fn(() => Promise.resolve({
      ok: true as const, value: { accepted: true as const },
    }))
    const { slots } = await bench(_id => ({ session: { prompt } }))
    const face = injectedFace(slots) as { submitPrompt: (text: string) => Promise<{ ok: boolean }> }
    const result = await face.submitPrompt('部署确认:\n- 确认原因: x')
    expect(result.ok).toBe(true)
    expect(prompt).toHaveBeenCalledWith([{ type: 'text', text: '部署确认:\n- 确认原因: x' }], 'queue')
  })

  it('folds a business error into the declined branch of the injected verb', async () => {
    const prompt = vi.fn(() => Promise.resolve({
      ok: false as const,
      error: { code: 'session-conflict', message: 'conflict', details: {} },
    }))
    const { slots } = await bench(_id => ({ session: { prompt } }))
    const face = injectedFace(slots) as { submitPrompt: (text: string) => Promise<{ ok: boolean; message?: string }> }
    const result = await face.submitPrompt('x')
    expect(result).toEqual({ ok: false, message: 'conflict' })
  })

  it('declines without touching a session when the binding is gone', async () => {
    const { slots } = await bench()
    const face = injectedFace(slots) as { submitPrompt: (text: string) => Promise<{ ok: boolean; message?: string }> }
    const result = await face.submitPrompt('x')
    expect(result.ok).toBe(false)
  })

  it('removes the seat and dictionaries on fiber teardown (HMR safety)', async () => {
    const { fiber, slots, capture } = await bench()
    expect(slots.entriesOfSlot('tool.call.toolview')).toHaveLength(1)
    await fiber.dispose()
    expect(slots.entriesOfSlot('tool.call.toolview')).toHaveLength(0)
    expect(capture.localeDisposed).toBe(true)
  })
})
