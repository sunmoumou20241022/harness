/** Assistant reasoning disclosure, independent of Tool-call presentation. */
import { useState } from 'react'
import { DisclosureRow, IconThinkOutline14 } from '@deepseek-ai/dsh-client-ui-primitives'
import css from './ReasoningRow.module.css'

function firstLine(text: string): string {
  const newline = text.indexOf('\n')
  return newline === -1 ? text : text.slice(0, newline)
}

/**
 * Render one assistant reasoning block as the Think disclosure row.
 * While the turn runs, reasoning lives in the turn activity feed (single
 * animated copy); this record joins the transcript only after the turn
 * closes, including aborted turns' final think.
 * @param props.text - complete reasoning text.
 * @returns the reasoning disclosure.
 */
export function ReasoningRow({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false)
  return (
    // data-state stays a constant "ok" hook: the row only mounts after the
    // owning turn closes now, but settled goldens still anchor on
    // [data-variant="think"][data-state="ok"] for the transcript record.
    <div className={css.root} data-variant="think" data-state="ok">
      <DisclosureRow
        rowClassName={css.row}
        leadingClassName={css.leading}
        titleClassName={css.title}
        chevronClassName={css.chevron}
        icon={<IconThinkOutline14 size={14} />}
        title="Think"
        open={expanded}
        expandable
        expandOnRowClick
        onToggle={() => { setExpanded(value => !value) }}
        collapsedContent={(
          <>
            <span className={css.separator} aria-hidden />
            <span className={css.summary}>{firstLine(text)}</span>
          </>
        )}
      >
        <div className={css.thinkBody}>{text}</div>
      </DisclosureRow>
    </div>
  )
}
