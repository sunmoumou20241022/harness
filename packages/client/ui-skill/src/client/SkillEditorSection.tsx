import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type {
  EditableSkillDocument, EditableSkillEntry, IApiClient,
} from '@deepseek-ai/dsh-client-connection/client'
import type { InjectFace, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { Button, IconRefreshOutline16 } from '@deepseek-ai/dsh-client-ui-primitives'
import type { SkillKey, en } from './locales.ts'
import css from './SkillEditorSection.module.css'

/** Wire dependencies supplied to the editor section by the plugin root. */
export interface SkillEditorSectionInjected {
  api: Pick<IApiClient, 'skills'>
  t: (key: SkillKey) => string
}

/** Props delivered by the settings-section slot outlet. */
export type SkillEditorSectionProps =
  PropsRuntime<'settings.section'> & Partial<InjectFace<SkillEditorSectionInjected>>

type LoadState = 'loading' | 'ready' | 'failed'
type SourceFilter = EditableSkillEntry['source'] | 'all'

function sourceLabel(source: EditableSkillEntry['source'], t: SkillEditorSectionInjected['t']): string {
  return source === 'user-dsh' ? t('editor.source.dsh') : t('editor.source.agents')
}

/**
 * Render the user-owned Skill document editor. Documents are addressed by name
 * and revision only; the host remains responsible for filesystem ownership.
 */
export function SkillEditorSection(props: SkillEditorSectionProps): ReactNode {
  const { api, t } = props
  if (api === undefined || t === undefined) return null
  return <LoadedSkillEditor api={api} t={t} />
}

function LoadedSkillEditor({ api, t }: SkillEditorSectionInjected): ReactNode {
  const [entries, setEntries] = useState<readonly EditableSkillEntry[]>([])
  const [selectedName, setSelectedName] = useState<string | undefined>()
  const [query, setQuery] = useState('')
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>('all')
  const [document, setDocument] = useState<EditableSkillDocument | undefined>()
  const [draft, setDraft] = useState('')
  const [loadState, setLoadState] = useState<LoadState>('loading')
  const [loadingDocument, setLoadingDocument] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | undefined>()
  const [saved, setSaved] = useState(false)
  const listRequest = useRef<AbortController | undefined>()

  const loadEntries = (): void => {
    listRequest.current?.abort()
    const controller = new AbortController()
    listRequest.current = controller
    setLoadState('loading')
    setError(undefined)
    setSaved(false)
    void api.skills.listEditable({}, controller.signal).then((response) => {
      if (controller.signal.aborted) return
      if (!response.result.ok) {
        setEntries([])
        setSelectedName(undefined)
        setLoadState('failed')
        setError(response.result.error.message)
        return
      }
      const value = response.result.value
      setEntries(value.skills)
      setSelectedName(current => value.skills.some(entry => entry.name === current)
        ? current
        : value.skills[0]?.name)
      setLoadState('ready')
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      setLoadState('failed')
      setError(reason instanceof Error ? reason.message : String(reason))
    })
  }

  useEffect(() => {
    loadEntries()
    return () => { listRequest.current?.abort() }
  }, [api])

  useEffect(() => {
    if (selectedName === undefined) {
      setDocument(undefined)
      setDraft('')
      setLoadingDocument(false)
      return
    }
    const controller = new AbortController()
    setLoadingDocument(true)
    setDocument(undefined)
    setDraft('')
    setError(undefined)
    setSaved(false)
    void api.skills.read({ name: selectedName }, controller.signal).then((response) => {
      if (!response.result.ok) {
        setError(response.result.error.message)
        return
      }
      setDocument(response.result.value)
      setDraft(response.result.value.content)
    }).catch((reason: unknown) => {
      if (controller.signal.aborted) return
      setError(reason instanceof Error ? reason.message : String(reason))
    }).finally(() => {
      if (!controller.signal.aborted) setLoadingDocument(false)
    })
    return () => { controller.abort() }
  }, [api, selectedName])

  const save = (): void => {
    if (document === undefined || selectedName === undefined || saving || draft === document.content) return
    const controller = new AbortController()
    setSaving(true)
    setError(undefined)
    setSaved(false)
    void api.skills.update({
      name: selectedName,
      content: draft,
      expectedRevision: document.revision,
    }, controller.signal).then((response) => {
      if (!response.result.ok) {
        setError(response.result.error.message)
        return
      }
      setDocument(response.result.value)
      setDraft(response.result.value.content)
      setSaved(true)
    }).catch((reason: unknown) => {
      setError(reason instanceof Error ? reason.message : String(reason))
    }).finally(() => {
      setSaving(false)
    })
  }

  const selected = entries.find(entry => entry.name === selectedName)
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const visibleEntries = entries.filter((entry) => {
    if (sourceFilter !== 'all' && entry.source !== sourceFilter) return false
    if (normalizedQuery === '') return true
    return [entry.name, entry.description, entry.whenToUse ?? '']
      .some(value => value.toLocaleLowerCase().includes(normalizedQuery))
  })
  const dirty = document !== undefined && draft !== document.content

  return (
    <div className={css.section}>
      <div className={css.heading}>
        <div>
          <h2 className={css.title}>{t('editor.title')}</h2>
          <p className={css.description}>{t('editor.description')}</p>
        </div>
        <Button
          className={css.refresh}
          variant="ghost"
          size="sm"
          aria-label={t('editor.reload')}
          disabled={loadState === 'loading' || saving}
          icon={<IconRefreshOutline16 size={14} />}
          onClick={loadEntries}
        />
      </div>
      {error !== undefined && <div className={css.error} role="alert">{error}</div>}
      <div className={css.workspace}>
        <aside className={css.sidebar} aria-label={t('editor.skills')}>
          <div className={css.sidebarTitle}>{t('editor.skills')}</div>
          <input
            className={css.search}
            type="search"
            aria-label={t('editor.search')}
            placeholder={t('editor.searchPlaceholder')}
            value={query}
            onChange={(event) => { setQuery(event.target.value) }}
          />
          <div className={css.filters} role="group" aria-label={t('editor.sourceFilter')}>
            {(['all', 'user-dsh', 'user-agents'] as const).map(filter => (
              <button
                key={filter}
                type="button"
                className={css.filter}
                data-selected={sourceFilter === filter ? 'true' : undefined}
                onClick={() => { setSourceFilter(filter) }}
              >
                {filter === 'all' ? t('editor.source.all') : sourceLabel(filter, t)}
              </button>
            ))}
          </div>
          {loadState === 'loading' && <div className={css.placeholder}>{t('editor.loading')}</div>}
          {loadState !== 'loading' && entries.length === 0 && (
            <div className={css.placeholder}>{t('editor.empty')}</div>
          )}
          {loadState !== 'loading' && entries.length > 0 && visibleEntries.length === 0 && (
            <div className={css.placeholder}>{t('editor.noMatches')}</div>
          )}
          {visibleEntries.map(entry => (
            <button
              key={`${entry.source}:${entry.name}`}
              type="button"
              className={css.skillButton}
              data-selected={entry.name === selectedName ? 'true' : undefined}
              onClick={() => { setSelectedName(entry.name) }}
            >
              <span className={css.skillName}>{entry.name}</span>
              <span className={css.skillSource}>{sourceLabel(entry.source, t)}</span>
            </button>
          ))}
        </aside>
        <section className={css.editor} aria-label={t('editor.document')}>
          {loadingDocument && <div className={css.placeholder}>{t('editor.loadingDocument')}</div>}
          {!loadingDocument && document === undefined && (
            <div className={css.placeholder}>{selected === undefined ? t('editor.select') : t('editor.unavailable')}</div>
          )}
          {!loadingDocument && document !== undefined && selected !== undefined && (
            <>
              <div className={css.documentHeader}>
                <div>
                  <h3 className={css.documentName}>{document.name}</h3>
                  <p className={css.documentMeta}>{sourceLabel(document.source, t)}</p>
                  <p className={css.documentDescription}>{document.description}</p>
                  {document.whenToUse !== undefined && document.whenToUse !== '' && (
                    <p className={css.documentWhen}>{document.whenToUse}</p>
                  )}
                  <div className={css.badges} aria-label={t('editor.invocation')}>
                    <span className={css.badge} data-muted={!document.modelInvocable || undefined}>
                      {document.modelInvocable ? t('editor.modelEnabled') : t('editor.modelDisabled')}
                    </span>
                    <span className={css.badge} data-muted={!document.userInvocable || undefined}>
                      {document.userInvocable ? t('editor.userEnabled') : t('editor.userDisabled')}
                    </span>
                  </div>
                </div>
                <span className={css.status} role="status">
                  {saved ? t('editor.saved') : dirty ? t('editor.unsaved') : ''}
                </span>
              </div>
              <textarea
                className={css.textarea}
                aria-label={t('editor.content')}
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value)
                  setSaved(false)
                }}
                spellCheck={false}
              />
              <div className={css.footer}>
                <span className={css.hint}>{t('editor.revision')}</span>
                <Button variant="primary" size="sm" disabled={!dirty || saving} onClick={save}>
                  {saving ? t('editor.saving') : t('editor.save')}
                </Button>
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  )
}

export type SkillEditorTranslationKey = keyof typeof en
