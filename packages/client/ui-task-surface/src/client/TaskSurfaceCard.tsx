// TaskSurfaceCard: the keyed `dsh/task-surface` toolview. The card renders
// the frozen normalized model carried by the settled call's durable result
// metadata — never the current session state — so replay stays stable. The
// Markdown policy is the package's untrusted-content contract (alt-only
// remote images, omitted raw HTML); field controls are declarative only and
// submit posts one ordinary user message formatted by the domain's own
// formatter, which is what closes the active occurrence downstream.

import { useMemo, useState } from 'react'
import { DiffBlock, IconChevronDownOutline14, IconChevronUpOutline14, MarkdownText } from '@deepseek-ai/dsh-client-ui-primitives'
import type {
  TaskSurfaceBlock, TaskSurfaceField, TaskSurfaceFieldValue, TaskSurfaceModelV1,
} from '@deepseek-ai/dsh-task-surface/client'
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import type { PropsLocale, TranslateNS } from '@deepseek-ai/dsh-client-ui-slots'
import {
  decodeTaskSurfacePresentationMeta, formatTaskSurfaceSubmission, normalizeTaskSurfaceValues,
} from '@deepseek-ai/dsh-task-surface/client'
import css from './TaskSurfaceCard.module.css'

/** The package Markdown policy, enforced at the only render site. */
const MARKDOWN_POLICY = { images: 'alt-only', html: 'omit' } as const

/** Injected submit verb: post one ordinary user message into the owning session. */
export interface TaskSurfaceSubmit {
  /**
   * Send the formatted submission text.
   * @param text - deterministic plain-text summary from the domain formatter.
   * @returns acceptance, or a user-displayable failure message.
   */
  submitPrompt: (text: string) => Promise<{ ok: true } | { ok: false; message: string }>
}

/** Full card props: the toolview runtime share, this package's locale seat, and the submit verb. */
export type TaskSurfaceCardProps = ToolCallViewProps & PropsLocale<'task-surface'> & TaskSurfaceSubmit

/** Draft state: declared values keyed by field id (undefined = untouched). */
type FieldDrafts = Record<string, TaskSurfaceFieldValue | undefined>

/** Initial drafts from each field's declared initial value. */
function initialDrafts(model: TaskSurfaceModelV1): FieldDrafts {
  const drafts: Record<string, TaskSurfaceFieldValue | undefined> = {}
  for (const field of model.fields ?? []) {
    if (field.kind === 'toggle') drafts[field.id] = field.initial ?? false
    else if (field.initial !== undefined) drafts[field.id] = field.initial
  }
  return drafts
}

/** Render one content block with the fixed policy. */
function Block({ block }: { block: TaskSurfaceBlock }) {
  switch (block.kind) {
    case 'markdown':
      return <MarkdownText text={block.text} policy={MARKDOWN_POLICY} />
    case 'metrics':
      return (
        <div className={css.metrics}>
          {block.items.map(item => (
            <div key={item.label} className={css.metric}>
              <span className={css.metricValue}>{item.value}</span>
              <span className={css.metricLabel}>{item.label}</span>
              {item.detail !== undefined ? <span className={css.metricDetail}>{item.detail}</span> : null}
            </div>
          ))}
        </div>
      )
    case 'table':
      return (
        <div className={css.tableScroll}>
          <table className={css.table}>
            <thead>
              <tr>{block.columns.map(column => <th key={column.id}>{column.label}</th>)}</tr>
            </thead>
            <tbody>
              {block.rows.map((row, index) => (
                <tr key={index}>
                  {block.columns.map((column) => {
                    const value = row[column.id]
                    return <td key={column.id}>{value === null ? '' : String(value)}</td>
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )
    case 'diff':
      return (
        <DiffBlock
          diffs={[{
            path: block.path ?? '',
            oldText: block.before,
            newText: block.after,
          }]}
        />
      )
    case 'notice':
      return <div className={css.notice} data-tone={block.tone}>{block.text}</div>
  }
}

/** One declared field's editor over the shared draft state. */
function FieldControl({ field, value, onChange, t, disabled }: {
  field: TaskSurfaceField
  value: TaskSurfaceFieldValue | undefined
  onChange: (next: TaskSurfaceFieldValue) => void
  t: TranslateNS<'task-surface'>
  disabled: boolean
}) {
  const move = (from: number, to: number): void => {
    const order = typeof value === 'object' ? [...value] : []
    const [item] = order.splice(from, 1)
    if (item === undefined) return
    order.splice(to, 0, item)
    onChange(order)
  }
  switch (field.kind) {
    case 'text': {
      const fieldId = `ts-field-${field.id}`
      const commonProps = {
        id: fieldId,
        value: typeof value === 'string' ? value : '',
        disabled,
        required: field.required === true,
        onChange: (event: { target: { value: string } }) => { onChange(event.target.value) },
      }
      return (
        <div className={css.field}>
          <label htmlFor={fieldId} className={css.fieldLabel}>
            {field.label}
            {field.required === true ? <span className={css.fieldRequired}> ({t('field.required')})</span> : null}
          </label>
          {field.multiline === true
            ? <textarea {...commonProps} className={css.textarea} rows={3} />
            : <input {...commonProps} className={css.input} type="text" />}
        </div>
      )
    }
    case 'choice': {
      const fieldId = `ts-field-${field.id}`
      return (
        <div className={css.field}>
          <label className={css.fieldLabel} htmlFor={fieldId}>{field.label}</label>
          <select
            id={fieldId}
            className={css.select}
            disabled={disabled}
            value={typeof value === 'string' ? value : ''}
            onChange={(event) => {
              if (event.target.value !== '') onChange(event.target.value)
            }}
          >
            <option value="" disabled hidden></option>
            {field.options.map(option => (
              <option key={option.id} value={option.id}>{option.detail === undefined ? option.label : `${option.label} — ${option.detail}`}</option>
            ))}
          </select>
        </div>
      )
    }
    case 'multi-choice':
      return (
        <fieldset className={css.fieldGroup}>
          <legend className={css.fieldLabel}>{field.label}</legend>
          {field.options.map((option) => {
            const selected = Array.isArray(value) && value.includes(option.id)
            return (
              <label key={option.id} className={css.checkRow}>
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={selected}
                  onChange={() => {
                    const current = typeof value === 'object' ? value : []
                    onChange(selected ? current.filter(id => id !== option.id) : [...current, option.id])
                  }}
                />
                <span>{option.detail === undefined ? option.label : `${option.label} — ${option.detail}`}</span>
              </label>
            )
          })}
        </fieldset>
      )
    case 'toggle':
      return (
        <label className={css.checkRow}>
          <input
            type="checkbox"
            disabled={disabled}
            checked={value === true}
            onChange={(event) => { onChange(event.target.checked) }}
          />
          <span>{field.label}</span>
        </label>
      )
    case 'order': {
      const order = typeof value === 'object' ? value : []
      const labelOf = (id: string): string => field.options.find(option => option.id === id)?.label ?? id
      return (
        <fieldset className={css.fieldGroup}>
          <legend className={css.fieldLabel}>{field.label}</legend>
          <ol className={css.orderList}>
            {order.map((id, index) => (
              <li key={id} className={css.orderItem}>
                <span className={css.orderLabel}>{labelOf(id)}</span>
                <span className={css.orderControls}>
                  <button
                    type="button"
                    className={css.orderButton}
                    aria-label={t('field.order.up')}
                    disabled={disabled || index === 0}
                    onClick={() => { move(index, index - 1) }}
                  >
                    <IconChevronUpOutline14 />
                  </button>
                  <button
                    type="button"
                    className={css.orderButton}
                    aria-label={t('field.order.down')}
                    disabled={disabled || index === order.length - 1}
                    onClick={() => { move(index, index + 1) }}
                  >
                    <IconChevronDownOutline14 />
                  </button>
                </span>
              </li>
            ))}
          </ol>
        </fieldset>
      )
    }
  }
}

/**
 * One Task Surface transcript card.
 * @param props - frozen call slice, locale seat, and the injected submit verb.
 * @returns the declarative surface, or the durable output fallback.
 */
export function TaskSurfaceCard({ block, t, submitPrompt }: TaskSurfaceCardProps) {
  // The dispatch routed here on a decodable meta; decode once per render for
  // the model itself. A throw here means the wire changed under an older UI:
  // degrade to the durable output instead of dropping the call.
  const surface = useMemo(() => {
    if (!('kind' in block)) return undefined
    try {
      return decodeTaskSurfacePresentationMeta(block.meta)
    } catch {
      return undefined
    }
  }, [block])
  const [drafts, setDrafts] = useState<FieldDrafts>(() => surface?.model === undefined ? {} : initialDrafts(surface.model))
  const [phase, setPhase] = useState<'idle' | 'submitting' | 'submitted'>('idle')
  const [failure, setFailure] = useState<string | null>(null)

  if (surface === undefined) {
    return <div className={css.unavailable}>{t('card.unavailable')}</div>
  }

  const model = surface.model
  const missingRequired = (model.fields ?? [])
    .filter(field => field.kind === 'text' && field.required === true && !(field.id in drafts))
  const blocked = phase !== 'idle' || missingRequired.length > 0

  const onSubmit = (): void => {
    if (phase !== 'idle') return
    let text: string
    try {
      const values = normalizeTaskSurfaceValues(model, drafts)
      text = formatTaskSurfaceSubmission(model, values)
    } catch {
      setFailure(t('card.invalid'))
      return
    }
    setPhase('submitting')
    setFailure(null)
    void submitPrompt(text).then((result) => {
      if (result.ok) {
        setPhase('submitted')
      } else {
        setFailure(result.message)
        setPhase('idle')
      }
    })
  }

  return (
    <div className={css.card}>
      <header className={css.header}>
        <h4 className={css.title}>{model.title}</h4>
        {model.description !== undefined ? <p className={css.description}>{model.description}</p> : null}
      </header>
      {model.sections.map(section => (
        <section key={section.id} className={section.layout?.kind === 'grid' ? css.gridSection : css.stackSection} data-columns={section.layout?.kind === 'grid' ? section.layout.columns : undefined}>
          {section.title !== undefined ? <h5 className={css.sectionTitle}>{section.title}</h5> : null}
          {section.blocks.map((entry, index) => <Block key={index} block={entry} />)}
        </section>
      ))}
      {(model.fields?.length ?? 0) > 0 && phase !== 'submitted'
        ? (
          <div className={css.fields} aria-label={t('card.fields')}>
            {model.fields?.map(field => (
              <FieldControl
                key={field.id}
                field={field}
                value={drafts[field.id]}
                disabled={phase !== 'idle'}
                t={t}
                onChange={(next) => { setDrafts(previous => ({ ...previous, [field.id]: next })) }}
              />
            ))}
          </div>
        )
        : null}
      <footer className={css.footer}>
        {phase === 'submitted'
          ? <span className={css.submitted}>{t('card.state.submitted')}</span>
          : (
            <button type="button" className={css.submit} disabled={blocked} onClick={onSubmit}>
              {phase === 'submitting' ? `${model.submit.label}…` : model.submit.label}
            </button>
          )}
        <span className={css.status} role="status">
          {failure === null ? null : `${t('card.submit.failed')}: ${failure}`}
        </span>
      </footer>
    </div>
  )
}
