/** Bounded parser, normalizer, and value validator for Task Surface JSON. */

import { TaskSurfaceError } from './domain.ts'
import {
  TASK_SURFACE_VERSION,
  TaskSurfaceDismissalId as brandTaskSurfaceDismissalId,
  TaskSurfaceId as brandTaskSurfaceId,
  TaskSurfaceSubmissionId as brandTaskSurfaceSubmissionId,
} from './runtime.ts'
import type {
  TaskSurfaceDismissalId,
  TaskSurfaceId,
  TaskSurfaceSubmissionId,
} from './types.ts'
import type {
  TaskSurfaceBlock,
  TaskSurfaceDismissedEventData,
  TaskSurfaceField,
  TaskSurfaceFieldValue,
  TaskSurfaceLayout,
  TaskSurfaceLimits,
  TaskSurfaceMarkdownPolicy,
  TaskSurfaceMetric,
  TaskSurfaceModelV1,
  TaskSurfaceOption,
  TaskSurfacePresentationMeta,
  TaskSurfaceSection,
  TaskSurfaceSubmissionSummary,
  TaskSurfaceTableColumn,
  TaskSurfaceTableValue,
  TaskSurfaceValues,
} from './types.ts'

const IDENTIFIER = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/

/** Default model, collection, and submission limits. */
export const DEFAULT_TASK_SURFACE_LIMITS: TaskSurfaceLimits = Object.freeze({
  maxModelBytes: 64 * 1024,
  maxBlocks: 64,
  maxFields: 32,
  maxTableRows: 200,
  maxSubmissionBytes: 32 * 1024,
})

/** Renderer policy for all Task Surface Markdown blocks. */
export const TASK_SURFACE_MARKDOWN_POLICY: TaskSurfaceMarkdownPolicy = Object.freeze({
  remoteImages: 'alt-only',
  rawHtml: 'omit',
  embeddedMedia: 'omit',
  automaticLinkPreviews: false,
  linksRequireUserActivation: true,
  allowedLinkProtocols: ['http:', 'https:'] as const,
})

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function fail(message: string, path?: string): never {
  throw new TaskSurfaceError(message, 'TASK_SURFACE_INVALID_MODEL', path)
}

function unsupported(message: string, path?: string): never {
  throw new TaskSurfaceError(message, 'TASK_SURFACE_UNSUPPORTED_VERSION', path)
}

function limit(message: string, path?: string): never {
  throw new TaskSurfaceError(message, 'TASK_SURFACE_LIMIT_EXCEEDED', path)
}

function invalidValues(message: string, path?: string): never {
  throw new TaskSurfaceError(message, 'TASK_SURFACE_INVALID_VALUES', path)
}

function exactKeys(value: Record<string, unknown>, expected: readonly string[], path: string): void {
  const actual = Object.keys(value).sort()
  const wanted = [...expected].sort()
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    fail(`must contain exactly ${wanted.join(', ')} fields`, path)
  }
}

function requiredString(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) fail('must be a non-empty string', path)
  return value.trim()
}

function textValue(value: unknown, path: string, allowEmpty = false): string {
  if (typeof value !== 'string' || (!allowEmpty && value.length === 0)) fail('must be text', path)
  return value
}

function booleanValue(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean') fail('must be boolean', path)
  return value
}

function safeNumber(value: unknown, path: string): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail('must be a finite number', path)
  return value
}

function arrayValue(value: unknown, path: string): readonly unknown[] {
  if (!Array.isArray(value)) fail('must be an array', path)
  return value
}

function identifier(value: unknown, path: string): string {
  const result = requiredString(value, path)
  if (!IDENTIFIER.test(result)) fail('must be lower-kebab-case', path)
  return result
}

function uniqueIds(values: readonly string[], path: string): void {
  if (new Set(values).size !== values.length) fail('must contain unique ids', path)
}

function normalizedLimits(input: Partial<TaskSurfaceLimits> = {}): TaskSurfaceLimits {
  const result = {
    maxModelBytes: input.maxModelBytes ?? DEFAULT_TASK_SURFACE_LIMITS.maxModelBytes,
    maxBlocks: input.maxBlocks ?? DEFAULT_TASK_SURFACE_LIMITS.maxBlocks,
    maxFields: input.maxFields ?? DEFAULT_TASK_SURFACE_LIMITS.maxFields,
    maxTableRows: input.maxTableRows ?? DEFAULT_TASK_SURFACE_LIMITS.maxTableRows,
    maxSubmissionBytes: input.maxSubmissionBytes ?? DEFAULT_TASK_SURFACE_LIMITS.maxSubmissionBytes,
  }
  for (const [key, value] of Object.entries(result)) {
    if (!Number.isSafeInteger(value) || value < 1) {
      throw new TaskSurfaceError(`${key} must be a positive safe integer`, 'TASK_SURFACE_LIMIT_EXCEEDED', key)
    }
  }
  return Object.freeze(result)
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).byteLength
}

function freeze<T>(value: T): T {
  if (typeof value !== 'object' || value === null || Object.isFrozen(value)) return value
  Object.freeze(value)
  for (const child of Object.values(value)) freeze(child)
  return value
}

function option(value: unknown, path: string): TaskSurfaceOption {
  if (!isRecord(value)) fail('must be an object', path)
  const hasDetail = value['detail'] !== undefined
  exactKeys(value, hasDetail ? ['id', 'label', 'detail'] : ['id', 'label'], path)
  return {
    id: identifier(value['id'], `${path}.id`),
    label: requiredString(value['label'], `${path}.label`),
    ...(hasDetail ? { detail: textValue(value['detail'], `${path}.detail`, true) } : {}),
  }
}

function options(value: unknown, path: string): readonly TaskSurfaceOption[] {
  const entries = arrayValue(value, path)
  if (entries.length === 0) fail('must contain at least one option', path)
  const result = entries.map((entry, index) => option(entry, `${path}[${index}]`))
  uniqueIds(result.map(entry => entry.id), path)
  return result
}

function optionIds(value: unknown, allowed: ReadonlySet<string>, path: string, exact: boolean): readonly string[] {
  const entries = arrayValue(value, path).map((entry, index) => identifier(entry, `${path}[${index}]`))
  uniqueIds(entries, path)
  if (entries.some(entry => !allowed.has(entry))) fail('contains an unknown option id', path)
  if (exact && (entries.length !== allowed.size || [...allowed].some(entry => !entries.includes(entry)))) {
    fail('must contain every option id exactly once', path)
  }
  return entries
}

function field(value: unknown, path: string): TaskSurfaceField {
  if (!isRecord(value)) fail('must be an object', path)
  const kind = value['kind']
  if (typeof kind !== 'string') fail('kind must be a string', `${path}.kind`)
  switch (kind) {
    case 'text': {
      const hasMultiline = value['multiline'] !== undefined
      const hasRequired = value['required'] !== undefined
      const hasInitial = value['initial'] !== undefined
      exactKeys(value, ['id', 'label', ...(hasMultiline ? ['multiline'] : []), ...(hasRequired ? ['required'] : []), ...(hasInitial ? ['initial'] : []), 'kind'], path)
      return {
        kind,
        id: identifier(value['id'], `${path}.id`),
        label: requiredString(value['label'], `${path}.label`),
        ...(hasMultiline ? { multiline: booleanValue(value['multiline'], `${path}.multiline`) } : {}),
        ...(hasRequired ? { required: booleanValue(value['required'], `${path}.required`) } : {}),
        ...(hasInitial ? { initial: textValue(value['initial'], `${path}.initial`, true) } : {}),
      }
    }
    case 'choice': {
      const resultOptions = options(value['options'], `${path}.options`)
      const hasInitial = value['initial'] !== undefined
      exactKeys(value, hasInitial ? ['id', 'initial', 'kind', 'label', 'options'] : ['id', 'kind', 'label', 'options'], path)
      const initial = hasInitial ? identifier(value['initial'], `${path}.initial`) : undefined
      if (initial !== undefined && !resultOptions.some(entry => entry.id === initial)) fail('initial must name an option', `${path}.initial`)
      return {
        kind,
        id: identifier(value['id'], `${path}.id`),
        label: requiredString(value['label'], `${path}.label`),
        options: resultOptions,
        ...(initial === undefined ? {} : { initial }),
      }
    }
    case 'multi-choice':
    case 'order': {
      const resultOptions = options(value['options'], `${path}.options`)
      const hasInitial = value['initial'] !== undefined
      exactKeys(value, hasInitial ? ['id', 'initial', 'kind', 'label', 'options'] : ['id', 'kind', 'label', 'options'], path)
      const initial = hasInitial
        ? optionIds(value['initial'], new Set(resultOptions.map(entry => entry.id)), `${path}.initial`, kind === 'order')
        : undefined
      return {
        kind,
        id: identifier(value['id'], `${path}.id`),
        label: requiredString(value['label'], `${path}.label`),
        options: resultOptions,
        ...(initial === undefined ? {} : { initial }),
      }
    }
    case 'toggle': {
      const hasInitial = value['initial'] !== undefined
      exactKeys(value, hasInitial ? ['id', 'initial', 'kind', 'label'] : ['id', 'kind', 'label'], path)
      return {
        kind,
        id: identifier(value['id'], `${path}.id`),
        label: requiredString(value['label'], `${path}.label`),
        ...(hasInitial ? { initial: booleanValue(value['initial'], `${path}.initial`) } : {}),
      }
    }
    default:
      fail(`unsupported field kind ${kind}`, `${path}.kind`)
  }
}

function tableColumn(value: unknown, path: string): TaskSurfaceTableColumn {
  if (!isRecord(value)) fail('must be an object', path)
  exactKeys(value, ['id', 'label'], path)
  return { id: identifier(value['id'], `${path}.id`), label: requiredString(value['label'], `${path}.label`) }
}

function tableValue(value: unknown, path: string): TaskSurfaceTableValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value
  return safeNumber(value, path)
}

function block(value: unknown, path: string): TaskSurfaceBlock {
  if (!isRecord(value)) fail('must be an object', path)
  const kind = value['kind']
  if (typeof kind !== 'string') fail('kind must be a string', `${path}.kind`)
  switch (kind) {
    case 'markdown':
      exactKeys(value, ['kind', 'text'], path)
      return { kind, text: textValue(value['text'], `${path}.text`) }
    case 'notice': {
      exactKeys(value, ['kind', 'text', 'tone'], path)
      const tone = value['tone']
      if (tone !== 'neutral' && tone !== 'info' && tone !== 'warning') fail('tone is invalid', `${path}.tone`)
      return { kind, tone, text: textValue(value['text'], `${path}.text`) }
    }
    case 'metrics': {
      exactKeys(value, ['items', 'kind'], path)
      const entries = arrayValue(value['items'], `${path}.items`)
      if (entries.length === 0) fail('must contain at least one metric', `${path}.items`)
      const items: TaskSurfaceMetric[] = entries.map((entry, index) => {
        const itemPath = `${path}.items[${index}]`
        if (!isRecord(entry)) fail('must be an object', itemPath)
        const hasDetail = entry['detail'] !== undefined
        exactKeys(entry, hasDetail ? ['detail', 'label', 'value'] : ['label', 'value'], itemPath)
        return {
          label: requiredString(entry['label'], `${itemPath}.label`),
          value: textValue(entry['value'], `${itemPath}.value`),
          ...(hasDetail ? { detail: textValue(entry['detail'], `${itemPath}.detail`, true) } : {}),
        }
      })
      return { kind, items }
    }
    case 'table': {
      exactKeys(value, ['columns', 'kind', 'rows'], path)
      const columns = arrayValue(value['columns'], `${path}.columns`).map((entry, index) => tableColumn(entry, `${path}.columns[${index}]`))
      if (columns.length === 0) fail('must contain at least one column', `${path}.columns`)
      uniqueIds(columns.map(entry => entry.id), `${path}.columns`)
      const columnIds = columns.map(entry => entry.id)
      const rows = arrayValue(value['rows'], `${path}.rows`).map((entry, index) => {
        const rowPath = `${path}.rows[${index}]`
        if (!isRecord(entry)) fail('must be an object', rowPath)
        exactKeys(entry, columnIds, rowPath)
        return Object.fromEntries(columnIds.map(id => [id, tableValue(entry[id], `${rowPath}.${id}`)]))
      })
      return { kind, columns, rows }
    }
    case 'diff': {
      const hasPath = value['path'] !== undefined
      const hasLanguage = value['language'] !== undefined
      exactKeys(value, ['after', 'before', 'kind', ...(hasLanguage ? ['language'] : []), ...(hasPath ? ['path'] : [])], path)
      const before = value['before'] === null ? null : textValue(value['before'], `${path}.before`, true)
      return {
        kind,
        before,
        after: textValue(value['after'], `${path}.after`, true),
        ...(hasPath ? { path: requiredString(value['path'], `${path}.path`) } : {}),
        ...(hasLanguage ? { language: requiredString(value['language'], `${path}.language`) } : {}),
      }
    }
    default:
      fail(`unsupported block kind ${kind}`, `${path}.kind`)
  }
}

function layout(value: unknown, path: string): TaskSurfaceLayout {
  if (!isRecord(value)) fail('must be an object', path)
  if (value['kind'] === 'stack') {
    exactKeys(value, ['kind'], path)
    return { kind: 'stack' }
  }
  if (value['kind'] === 'grid') {
    exactKeys(value, ['columns', 'kind'], path)
    if (value['columns'] !== 2 && value['columns'] !== 3) fail('grid columns must be 2 or 3', `${path}.columns`)
    return { kind: 'grid', columns: value['columns'] }
  }
  fail('kind is invalid', `${path}.kind`)
}

function section(value: unknown, path: string): TaskSurfaceSection {
  if (!isRecord(value)) fail('must be an object', path)
  const hasTitle = value['title'] !== undefined
  const hasLayout = value['layout'] !== undefined
  exactKeys(value, ['blocks', 'id', ...(hasLayout ? ['layout'] : []), ...(hasTitle ? ['title'] : [])], path)
  const blocks = arrayValue(value['blocks'], `${path}.blocks`)
  if (blocks.length === 0) fail('must contain at least one block', `${path}.blocks`)
  return {
    id: identifier(value['id'], `${path}.id`),
    ...(hasTitle ? { title: requiredString(value['title'], `${path}.title`) } : {}),
    ...(hasLayout ? { layout: layout(value['layout'], `${path}.layout`) } : {}),
    blocks: blocks.map((entry, index) => block(entry, `${path}.blocks[${index}]`)),
  }
}

function model(value: unknown, limits: TaskSurfaceLimits): TaskSurfaceModelV1 {
  if (!isRecord(value)) fail('model must be an object', 'model')
  const hasDescription = value['description'] !== undefined
  const hasFields = value['fields'] !== undefined
  exactKeys(value, ['sections', 'submit', 'title', 'version', ...(hasDescription ? ['description'] : []), ...(hasFields ? ['fields'] : [])], 'model')
  if (value['version'] !== TASK_SURFACE_VERSION) unsupported(`unsupported Task Surface version ${String(value['version'])}`, 'model.version')
  const sections = arrayValue(value['sections'], 'model.sections')
  if (sections.length === 0) fail('must contain at least one section', 'model.sections')
  const normalizedSections = sections.map((entry, index) => section(entry, `model.sections[${index}]`))
  uniqueIds(normalizedSections.map(entry => entry.id), 'model.sections')
  const fields = hasFields ? arrayValue(value['fields'], 'model.fields').map((entry, index) => field(entry, `model.fields[${index}]`)) : undefined
  if (fields !== undefined) uniqueIds(fields.map(entry => entry.id), 'model.fields')
  const submit = value['submit']
  if (!isRecord(submit)) fail('must be an object', 'model.submit')
  exactKeys(submit, ['label'], 'model.submit')
  const normalized: TaskSurfaceModelV1 = {
    version: TASK_SURFACE_VERSION,
    title: requiredString(value['title'], 'model.title'),
    ...(hasDescription ? { description: textValue(value['description'], 'model.description', true) } : {}),
    sections: normalizedSections,
    ...(fields === undefined ? {} : { fields }),
    submit: { label: requiredString(submit['label'], 'model.submit.label') },
  }
  const blockCount = normalizedSections.reduce((total, entry) => total + entry.blocks.length, 0)
  if (blockCount > limits.maxBlocks) limit(`model contains ${blockCount} blocks, maximum is ${limits.maxBlocks}`, 'model.sections')
  if ((fields?.length ?? 0) > limits.maxFields) limit(`model contains ${fields?.length ?? 0} fields, maximum is ${limits.maxFields}`, 'model.fields')
  const tableRows = normalizedSections.flatMap(entry => entry.blocks).reduce(
    (total, entry) => total + (entry.kind === 'table' ? entry.rows.length : 0),
    0,
  )
  if (tableRows > limits.maxTableRows) limit(`model contains ${tableRows} table rows, maximum is ${limits.maxTableRows}`, 'model.sections')
  if (byteLength(JSON.stringify(normalized)) > limits.maxModelBytes) limit('normalized model exceeds the byte limit', 'model')
  return freeze(normalized)
}

/** Parse and normalize one untrusted model at the host boundary.
 * @param value - decoded JSON value to validate.
 * @param inputLimits - optional tighter limits for this parse.
 * @returns the recursively frozen normalized model.
 */
export function normalizeTaskSurfaceModel(value: unknown, inputLimits?: Partial<TaskSurfaceLimits>): TaskSurfaceModelV1 {
  return model(value, normalizedLimits(inputLimits))
}

/** Alias used by transport decoders that receive already JSON-shaped data. */
export const decodeTaskSurfaceModel = normalizeTaskSurfaceModel

/** Test whether a Markdown destination is an absolute ordinary HTTP(S) URL.
 * @param value - candidate URL text.
 * @returns whether the value uses an allowed absolute HTTP(S) URL.
 */
export function isTaskSurfaceMarkdownUrl(value: string): boolean {
  if (typeof value !== 'string' || value.trim() !== value || value.length === 0) return false
  try {
    const parsed = new URL(value)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

/** Validate one URL according to the Task Surface Markdown policy.
 * @param value - candidate URL text.
 * @returns the validated URL text.
 */
export function assertTaskSurfaceMarkdownUrl(value: string): string {
  if (!isTaskSurfaceMarkdownUrl(value)) {
    throw new TaskSurfaceError('Markdown links must use an absolute HTTP(S) URL', 'TASK_SURFACE_INVALID_URL')
  }
  return value
}

function valueForField(fieldDefinition: TaskSurfaceField, value: unknown, path: string): TaskSurfaceFieldValue {
  switch (fieldDefinition.kind) {
    case 'text':
      if (typeof value !== 'string') invalidValues('must be text', path)
      if (fieldDefinition.required && value.trim().length === 0) invalidValues('required text must not be empty', path)
      return value
    case 'choice':
      if (typeof value !== 'string' || !fieldDefinition.options.some(optionEntry => optionEntry.id === value)) invalidValues('must name one declared option', path)
      return value
    case 'toggle':
      if (typeof value !== 'boolean') invalidValues('must be boolean', path)
      return value
    case 'multi-choice':
    case 'order': {
      const allowed = new Set(fieldDefinition.options.map(optionEntry => optionEntry.id))
      const exact = fieldDefinition.kind === 'order'
      return optionIds(value, allowed, path, exact)
    }
    default:
      fieldDefinition satisfies never
      invalidValues('field kind is invalid', path)
  }
}

/** Validate and normalize submitted values against the declared fields.
 * @param surfaceModel - normalized model declaring the accepted fields.
 * @param values - decoded submitted values.
 * @param inputLimits - optional tighter submission limits.
 * @returns recursively frozen normalized field values.
 */
export function normalizeTaskSurfaceValues(
  surfaceModel: TaskSurfaceModelV1,
  values: unknown,
  inputLimits?: Partial<TaskSurfaceLimits>,
): TaskSurfaceValues {
  if (!isRecord(values)) invalidValues('values must be an object')
  const fields = surfaceModel.fields ?? []
  const declarations = new Map(fields.map(entry => [entry.id, entry]))
  for (const key of Object.keys(values)) if (!declarations.has(key)) invalidValues(`unknown field ${key}`, `values.${key}`)
  for (const fieldDefinition of fields) {
    if (fieldDefinition.kind === 'text' && fieldDefinition.required && !(fieldDefinition.id in values)) {
      invalidValues(`missing required field ${fieldDefinition.id}`, `values.${fieldDefinition.id}`)
    }
  }
  const normalized: Record<string, TaskSurfaceFieldValue> = {}
  for (const [id, raw] of Object.entries(values)) {
    const fieldDefinition = declarations.get(id)
    if (fieldDefinition === undefined) invalidValues(`unknown field ${id}`, `values.${id}`)
    normalized[id] = valueForField(fieldDefinition, raw, `values.${id}`)
  }
  const bytes = byteLength(JSON.stringify(normalized))
  const limits = normalizedLimits(inputLimits)
  if (bytes > limits.maxSubmissionBytes) limit('normalized submission exceeds the byte limit', 'values')
  return freeze(normalized)
}

/** Format a deterministic readable summary for a visible user message.
 * @param surfaceModel - normalized model declaring field order and labels.
 * @param values - normalized values to render.
 * @param note - optional non-empty user note.
 * @returns a deterministic plain-text submission summary.
 */

/** Render one submitted value as its user-visible label where the field declares options. */
function submissionValue(field: TaskSurfaceField, item: string | boolean): string {
  const id = String(item)
  return 'options' in field ? field.options.find(option => option.id === id)?.label ?? id : id
}

export function formatTaskSurfaceSubmission(
  surfaceModel: TaskSurfaceModelV1,
  values: TaskSurfaceValues,
  note?: string,
): string {
  const lines = [`${surfaceModel.title}:`]
  for (const field of surfaceModel.fields ?? []) {
    const value = values[field.id]
    if (value === undefined) continue
    // typeof-object discriminates where Array.isArray's negative branch would
    // retain readonly string[] (the declared value type).
    const rendered = typeof value === 'object'
      ? value.map(item => submissionValue(field, item)).join(', ')
      : submissionValue(field, value)
    lines.push(`- ${field.label}: ${rendered}`)
  }
  if (note !== undefined) {
    if (typeof note !== 'string' || note.trim().length === 0) invalidValues('note must be non-empty text', 'note')
    lines.push(`- Note: ${note.trim()}`)
  }
  return lines.join('\n')
}

/** Decode presentation metadata and reject malformed Task Surface values.
 * @param value - decoded metadata candidate.
 * @param inputLimits - optional tighter model limits.
 * @returns normalized presentation metadata, or undefined for another metadata kind.
 */
export function decodeTaskSurfacePresentationMeta(
  value: unknown,
  inputLimits?: Partial<TaskSurfaceLimits>,
): TaskSurfacePresentationMeta | undefined {
  if (!isRecord(value) || value['kind'] !== 'dsh/task-surface') return undefined
  if (value['version'] !== TASK_SURFACE_VERSION) unsupported(`unsupported Task Surface metadata version ${String(value['version'])}`, 'meta.version')
  exactKeys(value, ['kind', 'model', 'surfaceId', 'version'], 'meta')
  const surfaceId = requiredString(value['surfaceId'], 'meta.surfaceId')
  return freeze({
    kind: 'dsh/task-surface',
    version: TASK_SURFACE_VERSION,
    surfaceId: brandTaskSurfaceId(surfaceId),
    model: normalizeTaskSurfaceModel(value['model'], inputLimits),
  })
}

/** Decode the durable dismissal event payload, or return undefined for another kind.
 * @param value - decoded event payload candidate.
 * @returns normalized dismissal data, or undefined for another event kind.
 */
export function decodeTaskSurfaceDismissed(value: unknown): TaskSurfaceDismissedEventData | undefined {
  if (!isRecord(value) || value['kind'] !== 'task-surface/dismissed') return undefined
  if (value['version'] !== TASK_SURFACE_VERSION) unsupported(`unsupported Task Surface dismissal version ${String(value['version'])}`, 'event.version')
  exactKeys(value, ['dismissalId', 'kind', 'surfaceId', 'version'], 'event')
  return {
    kind: 'task-surface/dismissed',
    version: TASK_SURFACE_VERSION,
    surfaceId: brandTaskSurfaceId(requiredString(value['surfaceId'], 'event.surfaceId')),
    dismissalId: brandTaskSurfaceDismissalId(requiredString(value['dismissalId'], 'event.dismissalId')),
  }
}

/** Validate the future transport summary while retaining the model's declared title.
 * @param surfaceModel - normalized model declaring the accepted fields.
 * @param values - decoded submitted values.
 * @param note - optional decoded note.
 * @param inputLimits - optional tighter submission limits.
 * @returns normalized submission summary.
 */
export function normalizeTaskSurfaceSubmission(
  surfaceModel: TaskSurfaceModelV1,
  values: unknown,
  note?: unknown,
  inputLimits?: Partial<TaskSurfaceLimits>,
): TaskSurfaceSubmissionSummary {
  const normalizedValues = normalizeTaskSurfaceValues(surfaceModel, values, inputLimits)
  const normalizedNote = note === undefined ? undefined : requiredString(note, 'note')
  return {
    title: surfaceModel.title,
    values: normalizedValues,
    ...(normalizedNote === undefined ? {} : { note: normalizedNote }),
  }
}

/** Brand an externally supplied identifier after requiring a non-empty string.
 * @param value - decoded identifier candidate.
 * @returns the opaque Task Surface identifier.
 */
export function normalizeTaskSurfaceId(value: unknown): TaskSurfaceId {
  return brandTaskSurfaceId(requiredString(value, 'surfaceId'))
}

/** Brand an externally supplied submission identifier after requiring a non-empty string.
 * @param value - decoded identifier candidate.
 * @returns the opaque Task Surface submission identifier.
 */
export function normalizeTaskSurfaceSubmissionId(value: unknown): TaskSurfaceSubmissionId {
  return brandTaskSurfaceSubmissionId(requiredString(value, 'submissionId'))
}

/** Brand an externally supplied dismissal identifier after requiring a non-empty string.
 * @param value - decoded identifier candidate.
 * @returns the opaque Task Surface dismissal identifier.
 */
export function normalizeTaskSurfaceDismissalId(value: unknown): TaskSurfaceDismissalId {
  return brandTaskSurfaceDismissalId(requiredString(value, 'dismissalId'))
}
