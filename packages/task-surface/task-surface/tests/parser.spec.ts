import { describe, expect, it } from 'vitest'
import {
  DEFAULT_TASK_SURFACE_LIMITS,
  TaskSurfaceError,
  assertTaskSurfaceMarkdownUrl,
  decodeTaskSurfacePresentationMeta,
  formatTaskSurfaceSubmission,
  isTaskSurfaceMarkdownUrl,
  normalizeTaskSurfaceModel,
  normalizeTaskSurfaceValues,
} from '../src/index.ts'

function model() {
  return {
    version: 1,
    title: 'Choose a rollout',
    description: 'Review the proposed rollout.',
    sections: [{
      id: 'summary',
      layout: { kind: 'stack' },
      blocks: [
        { kind: 'markdown', text: 'Review the change.' },
        { kind: 'table', columns: [{ id: 'name', label: 'Name' }], rows: [{ name: 'alpha' }] },
      ],
    }],
    fields: [
      { kind: 'text', id: 'reason', label: 'Reason', required: true },
      { kind: 'choice', id: 'region', label: 'Region', options: [{ id: 'us', label: 'US' }, { id: 'eu', label: 'EU' }], initial: 'us' },
      { kind: 'multi-choice', id: 'checks', label: 'Checks', options: [{ id: 'lint', label: 'Lint' }, { id: 'tests', label: 'Tests' }] },
      { kind: 'toggle', id: 'dry-run', label: 'Dry run', initial: false },
      { kind: 'order', id: 'priority', label: 'Priority', options: [{ id: 'speed', label: 'Speed' }, { id: 'safety', label: 'Safety' }], initial: ['safety', 'speed'] },
    ],
    submit: { label: 'Apply' },
  }
}

describe('Task Surface parser', () => {
  it('normalizes and freezes the bounded model', () => {
    const result = normalizeTaskSurfaceModel(model())
    expect(result.title).toBe('Choose a rollout')
    expect(Object.isFrozen(result)).toBe(true)
    expect(Object.isFrozen(result.sections[0])).toBe(true)
    expect(DEFAULT_TASK_SURFACE_LIMITS.maxModelBytes).toBe(64 * 1024)
  })

  it.each([
    ['unknown model key', () => normalizeTaskSurfaceModel({ ...model(), extra: true })],
    ['duplicate section id', () => normalizeTaskSurfaceModel({ ...model(), sections: [{ id: 'summary', blocks: [{ kind: 'markdown', text: 'a' }] }, { id: 'summary', blocks: [{ kind: 'markdown', text: 'b' }] }] })],
    ['invalid table row', () => normalizeTaskSurfaceModel({ ...model(), sections: [{ id: 'summary', blocks: [{ kind: 'table', columns: [{ id: 'name', label: 'Name' }], rows: [{ wrong: 'x' }] }] }] })],
    ['unsupported version', () => normalizeTaskSurfaceModel({ ...model(), version: 2 })],
  ])('rejects %s', (_name, parse) => {
    expect(parse).toThrow(TaskSurfaceError)
  })

  it('enforces model limits and URL policy', () => {
    expect(() => normalizeTaskSurfaceModel(model(), { maxBlocks: 1 })).toThrow(/maximum/)
    expect(isTaskSurfaceMarkdownUrl('https://example.com/docs')).toBe(true)
    expect(isTaskSurfaceMarkdownUrl('javascript:alert(1)')).toBe(false)
    expect(isTaskSurfaceMarkdownUrl(' /path')).toBe(false)
    expect(assertTaskSurfaceMarkdownUrl('http://example.com')).toBe('http://example.com')
    expect(() => assertTaskSurfaceMarkdownUrl('data:text/plain,unsafe')).toThrow(/HTTP\(S\)/)
  })

  it('validates declared values, required fields, and deterministic summaries', () => {
    const normalizedModel = normalizeTaskSurfaceModel(model())
    expect(() => normalizeTaskSurfaceValues(normalizedModel, {})).toThrow(/missing required/)
    const values = normalizeTaskSurfaceValues(normalizedModel, {
      reason: 'ship it',
      region: 'eu',
      checks: ['lint'],
      'dry-run': true,
      priority: ['speed', 'safety'],
    })
    expect(Object.isFrozen(values)).toBe(true)
    const summary = formatTaskSurfaceSubmission(normalizedModel, values, 'Proceed')
    expect(summary).toContain('- Reason: ship it')
    expect(summary).toContain('- Note: Proceed')
    // Option ids render as their declared labels; toggles stay booleans.
    expect(summary).toContain('- Region: EU')
    expect(summary).toContain('- Checks: Lint')
    expect(summary).toContain('- Dry run: true')
    expect(summary).toContain('- Priority: Speed, Safety')
    expect(() => normalizeTaskSurfaceValues(normalizedModel, { reason: 'x', unknown: true })).toThrow(/unknown field/)
    expect(() => normalizeTaskSurfaceValues(normalizedModel, { reason: 'x', region: 'asia' })).toThrow(/declared option/)
  })

  it('decodes only tagged presentation metadata and normalizes its model', () => {
    const meta = decodeTaskSurfacePresentationMeta({ kind: 'other', version: 1 })
    expect(meta).toBeUndefined()
    const decoded = decodeTaskSurfacePresentationMeta({
      kind: 'dsh/task-surface',
      version: 1,
      surfaceId: 'surface-1',
      model: model(),
    })
    expect(decoded?.surfaceId).toBe('surface-1')
    expect(decoded?.model.sections[0]?.blocks).toHaveLength(2)
  })
})
