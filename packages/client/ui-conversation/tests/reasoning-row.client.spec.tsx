// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { makeTranslate } from '@deepseek-ai/dsh-client-test-runtime'
import { zh as commonZh } from '@deepseek-ai/dsh-client-locale/src/locales/zh.ts'
import { AssistantMarkdown, type AssistantMarkdownProps } from '../src/client/chat/AssistantMarkdown.tsx'
import { zh } from '../src/client/locales.ts'

afterEach(() => { cleanup() })

const t = makeTranslate(zh, commonZh)
const renderMessageImages: AssistantMarkdownProps['renderMessageImages'] = () => null

describe('ReasoningRow', () => {
  it('keeps live reasoning out of the transcript, then shows the settled record', () => {
    // While the message streams, the turn activity feed owns the thinking
    // display: the transcript renders neither the Think row nor its text.
    const view = render(
      <AssistantMarkdown
        t={t}
        blocks={[{ kind: 'reasoning', text: 'Inspect the session\nNewest reasoning tokens' }]}
        streaming
        renderMessageImages={renderMessageImages}
      />,
    )
    expect(view.queryByText('Think')).toBeNull()
    expect(view.queryByText('Newest reasoning tokens')).toBeNull()
    expect(view.container.textContent).toBe('')

    // The message settles: the Think record joins the transcript, collapsed
    // to its opening line — the later reasoning prose stays tucked inside.
    view.rerender(
      <AssistantMarkdown
        t={t}
        blocks={[{ kind: 'reasoning', text: 'Inspect the session\nNewest reasoning tokens keep arriving' }]}
        streaming={false}
        renderMessageImages={renderMessageImages}
      />,
    )
    expect(view.getByText('Think')).toBeTruthy()
    expect(view.getByText('Inspect the session')).toBeTruthy()
    expect(view.queryByText(/keep arriving/)).toBeNull()
  })

  it('keeps a settled think step hidden while its turn is still open, then joins at close', () => {
    // Mid-turn, a finished step's reasoning still belongs to the activity
    // feed (the running checklist below), so a reasoning-only node paints
    // nothing in the transcript — not even an empty shell.
    const common = {
      t,
      blocks: [{ kind: 'reasoning', text: 'First step done' }, { kind: 'text', text: 'Working…' }] as const,
      renderMessageImages,
    }
    const view = render(
      <AssistantMarkdown {...common} streaming={false} hideThink />,
    )
    expect(view.queryByText('Think')).toBeNull()
    expect(view.queryByText('First step done')).toBeNull()
    expect(view.getByText('Working…')).toBeTruthy()

    const onlyThink = render(
      <AssistantMarkdown
        t={t}
        blocks={[{ kind: 'reasoning', text: 'Only thinking' }]}
        streaming={false}
        hideThink
        renderMessageImages={renderMessageImages}
      />,
    )
    expect(onlyThink.container.textContent).toBe('')
    expect(onlyThink.container.querySelector('[class*="root"]')).toBeNull()

    // The turn closes: every think record of the turn joins the transcript
    // at once as its expandable Think row.
    view.rerender(<AssistantMarkdown {...common} streaming={false} />)
    expect(view.getByText('Think')).toBeTruthy()
    expect(view.getByText('First step done')).toBeTruthy()
  })

  it('expands from either Think or the reasoning summary', () => {
    const view = render(
      <AssistantMarkdown
        t={t}
        blocks={[{ kind: 'reasoning', text: 'Inspect the session\nCheck persistence' }]}
        streaming={false}
        renderMessageImages={renderMessageImages}
      />,
    )
    const row = view.getByRole('button')

    fireEvent.click(view.getByText('Inspect the session'))
    expect(row.getAttribute('aria-expanded')).toBe('true')
    expect(view.getByText(/Check persistence/)).toBeTruthy()

    fireEvent.click(view.getByText('Think'))
    expect(row.getAttribute('aria-expanded')).toBe('false')
  })

  it('expanded Think drops the inline summary and renders plain prose, no IN card', () => {
    const view = render(
      <AssistantMarkdown
        t={t}
        blocks={[{ kind: 'reasoning', text: 'Inspect the session\nCheck persistence' }]}
        streaming={false}
        renderMessageImages={renderMessageImages}
      />,
    )
    fireEvent.click(view.getByText('Think'))
    expect(view.getAllByText(/Inspect the session/)).toHaveLength(1)
    expect(view.queryByText('IN')).toBeNull()
    expect(view.container.querySelector('[class*="ioCard"]')).toBeNull()
    expect(view.container.querySelector('[class*="thinkBody"]')).not.toBeNull()
  })
})
