// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { IApiClient } from '@deepseek-ai/dsh-client-connection/client'
import { SkillEditorSection } from '../src/client/SkillEditorSection.tsx'
import type { SkillEditorSectionProps } from '../src/client/SkillEditorSection.tsx'
import { en } from '../src/client/locales.ts'

const t = (key: keyof typeof en) => en[key]

afterEach(cleanup)

type SkillApi = Pick<IApiClient, 'skills'>

function response<T>(value: T) {
  return Promise.resolve({ result: { ok: true as const, value } })
}

function error(code: 'skill-conflict' | 'skill-not-found', message = 'failure') {
  return Promise.resolve({
    result: {
      ok: false as const,
      error: { code, message, details: code === 'skill-conflict' ? { name: 'fixture-editor', expected: 'fixture:1' } : { name: 'fixture-editor' } },
    },
  })
}

const entry = {
  name: 'fixture-editor',
  description: 'Fixture editor',
  whenToUse: 'Use for editor tests.',
  modelInvocable: true,
  userInvocable: true,
  source: 'user-dsh' as const,
}

const document = {
  ...entry,
  content: '# Original\n\nInstructions.\n',
  revision: 'fixture:1',
}

function props(api: SkillApi): SkillEditorSectionProps {
  return {
    api,
    t,
    close: vi.fn(),
  } as SkillEditorSectionProps
}

describe('SkillEditorSection', () => {
  it('lists editable user Skills and reads the selected document', async () => {
    const listEditable = vi.fn(() => response({ skills: [entry] }))
    const read = vi.fn(() => response(document))
    const api = {
      skills: {
        listEditable,
        read,
        update: vi.fn(),
      },
    } as unknown as SkillApi

    render(<SkillEditorSection {...props(api)} />)

    expect(await screen.findByRole('button', { name: /fixture-editor/ })).toBeTruthy()
    const textarea = await screen.findByRole('textbox', { name: en['editor.content'] })
    expect((textarea as HTMLTextAreaElement).value).toBe(document.content)
    expect(listEditable).toHaveBeenCalledWith({}, expect.any(AbortSignal))
    expect(read).toHaveBeenCalledWith({ name: 'fixture-editor' }, expect.any(AbortSignal))
    expect(screen.getAllByText(en['editor.source.dsh'])).toHaveLength(3)
  })

  it('filters the list by search text and Skill source without changing the document API', async () => {
    const compatible = {
      ...entry,
      name: 'compatible-helper',
      source: 'user-agents' as const,
    }
    const api = {
      skills: {
        listEditable: vi.fn(() => response({ skills: [entry, compatible] })),
        read: vi.fn(() => response(document)),
        update: vi.fn(),
      },
    } as unknown as SkillApi

    render(<SkillEditorSection {...props(api)} />)

    expect(await screen.findByRole('button', { name: /compatible-helper/ })).toBeTruthy()
    const search = screen.getByRole('searchbox', { name: en['editor.search'] })
    fireEvent.change(search, { target: { value: 'compatible' } })
    expect(screen.queryByRole('button', { name: /fixture-editor/ })).toBeNull()
    expect(screen.getByRole('button', { name: /compatible-helper/ })).toBeTruthy()

    fireEvent.change(search, { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: en['editor.source.dsh'] }))
    expect(screen.getByRole('button', { name: /fixture-editor/ })).toBeTruthy()
    expect(screen.queryByRole('button', { name: /compatible-helper/ })).toBeNull()
  })

  it('saves edited content with the opaque revision and adopts the returned revision', async () => {
    const updated = { ...document, content: '# Updated\n', revision: 'fixture:2' }
    const update = vi.fn(() => response(updated))
    const api = {
      skills: {
        listEditable: vi.fn(() => response({ skills: [entry] })),
        read: vi.fn(() => response(document)),
        update,
      },
    } as unknown as SkillApi

    render(<SkillEditorSection {...props(api)} />)
    const textarea = await screen.findByRole('textbox', { name: en['editor.content'] })
    fireEvent.change(textarea, { target: { value: updated.content } })

    const save = screen.getByRole('button', { name: en['editor.save'] })
    expect((save as HTMLButtonElement).disabled).toBe(false)
    fireEvent.click(save)

    await waitFor(() => {
      expect(update).toHaveBeenCalledWith({
        name: document.name,
        content: updated.content,
        expectedRevision: document.revision,
      }, expect.any(AbortSignal))
    })
    expect(await screen.findByText(en['editor.saved'])).toBeTruthy()
    expect((textarea as HTMLTextAreaElement).value).toBe(updated.content)
    expect((save as HTMLButtonElement).disabled).toBe(true)
  })

  it('keeps the draft and reports a stale revision conflict', async () => {
    const update = vi.fn(() => error('skill-conflict', 'The document changed elsewhere.'))
    const api = {
      skills: {
        listEditable: vi.fn(() => response({ skills: [entry] })),
        read: vi.fn(() => response(document)),
        update,
      },
    } as unknown as SkillApi

    render(<SkillEditorSection {...props(api)} />)
    const textarea = await screen.findByRole('textbox', { name: en['editor.content'] })
    const draft = '# Local draft\n'
    fireEvent.change(textarea, { target: { value: draft } })
    fireEvent.click(screen.getByRole('button', { name: en['editor.save'] }))

    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain('The document changed elsewhere.')
    expect((textarea as HTMLTextAreaElement).value).toBe(draft)
    expect(screen.queryByText(en['editor.saved'])).toBeNull()
  })

  it('shows a useful empty state when no editable Skills are available', async () => {
    const read = vi.fn()
    const api = {
      skills: {
        listEditable: vi.fn(() => response({ skills: [] })),
        read,
        update: vi.fn(),
      },
    } as unknown as SkillApi

    render(<SkillEditorSection {...props(api)} />)

    expect(await screen.findByText(en['editor.empty'])).toBeTruthy()
    expect(screen.getByText(en['editor.select'])).toBeTruthy()
    expect(read).not.toHaveBeenCalled()
  })
})
