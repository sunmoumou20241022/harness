/** Browser-safe Task Surface model and transport vocabulary. @module @deepseek-ai/dsh-task-surface/types */

import type { Branded } from '@deepseek-ai/dsh-brand'
import type { CallId, MessageId } from '@deepseek-ai/dsh-llm'
import type { JsonValue, SessionId } from '@deepseek-ai/dsh-session/types'

/** Opaque identity for one Task Surface occurrence. */
export type TaskSurfaceId = Branded<'TaskSurfaceId'>
/** Opaque idempotency identity for one submission attempt. */
export type TaskSurfaceSubmissionId = Branded<'TaskSurfaceSubmissionId'>
/** Opaque idempotency identity for one dismissal attempt. */
export type TaskSurfaceDismissalId = Branded<'TaskSurfaceDismissalId'>

/** Version-one declarative model rendered by a Web client. */
export interface TaskSurfaceModelV1 {
  readonly version: 1
  readonly title: string
  readonly description?: string
  readonly sections: readonly TaskSurfaceSection[]
  readonly fields?: readonly TaskSurfaceField[]
  readonly submit: { readonly label: string }
}

/** One presentation section in a Task Surface. */
export interface TaskSurfaceSection {
  readonly id: string
  readonly title?: string
  readonly layout?: TaskSurfaceLayout
  readonly blocks: readonly TaskSurfaceBlock[]
}

/** Responsive layout selected by the renderer. */
export type TaskSurfaceLayout =
  | { readonly kind: 'stack' }
  | { readonly kind: 'grid'; readonly columns: 2 | 3 }

/** JSON scalar accepted in a table cell. */
export type TaskSurfaceTableValue = string | number | boolean | null

/** One declarative content block. */
export type TaskSurfaceBlock =
  | { readonly kind: 'markdown'; readonly text: string }
  | {
    readonly kind: 'metrics'
    readonly items: readonly TaskSurfaceMetric[]
  }
  | {
    readonly kind: 'table'
    readonly columns: readonly TaskSurfaceTableColumn[]
    readonly rows: readonly Readonly<Record<string, TaskSurfaceTableValue>>[]
  }
  | {
    readonly kind: 'diff'
    readonly path?: string
    readonly before: string | null
    readonly after: string
    readonly language?: string
  }
  | {
    readonly kind: 'notice'
    readonly tone: 'neutral' | 'info' | 'warning'
    readonly text: string
  }

/** One compact metric displayed by a metrics block. */
export interface TaskSurfaceMetric {
  readonly label: string
  readonly value: string
  readonly detail?: string
}

/** One table column declaration. */
export interface TaskSurfaceTableColumn {
  readonly id: string
  readonly label: string
}

/** One field option used by choice, multi-choice, and order fields. */
export interface TaskSurfaceOption {
  readonly id: string
  readonly label: string
  readonly detail?: string
}

/** One declarative input field. */
export type TaskSurfaceField =
  | {
    readonly kind: 'text'
    readonly id: string
    readonly label: string
    readonly multiline?: boolean
    readonly required?: boolean
    readonly initial?: string
  }
  | {
    readonly kind: 'choice'
    readonly id: string
    readonly label: string
    readonly options: readonly TaskSurfaceOption[]
    readonly initial?: string
  }
  | {
    readonly kind: 'multi-choice'
    readonly id: string
    readonly label: string
    readonly options: readonly TaskSurfaceOption[]
    readonly initial?: readonly string[]
  }
  | {
    readonly kind: 'toggle'
    readonly id: string
    readonly label: string
    readonly initial?: boolean
  }
  | {
    readonly kind: 'order'
    readonly id: string
    readonly label: string
    readonly options: readonly TaskSurfaceOption[]
    readonly initial?: readonly string[]
  }

/** Limits applied to the complete normalized model and its nested values. */
export interface TaskSurfaceLimits {
  readonly maxModelBytes: number
  readonly maxBlocks: number
  readonly maxFields: number
  readonly maxTableRows: number
  readonly maxSubmissionBytes: number
}

/** One normalized model value submitted for a declared field. */
export type TaskSurfaceFieldValue = string | boolean | readonly string[]

/** Submitted values keyed by declared field id. */
export type TaskSurfaceValues = Readonly<Record<string, TaskSurfaceFieldValue>>

/** Replay metadata retained on the canonical tool result. */
export interface TaskSurfacePresentationMeta {
  readonly kind: 'dsh/task-surface'
  readonly version: 1
  readonly surfaceId: TaskSurfaceId
  readonly model: TaskSurfaceModelV1
}

/** Minimal active occurrence retained by the session projection. */
export interface TaskSurfaceActiveOccurrence {
  readonly callId: CallId
  readonly surfaceId: TaskSurfaceId
}

/** Session projection value for the currently open Task Surface. */
export interface TaskSurfaceProjection {
  readonly active: TaskSurfaceActiveOccurrence | null
}

/** Process-local submission phase reserved for the admission stage. */
export type TaskSurfaceSubmissionPhase = 'queued' | 'claiming'

/** Process-local pending submission joined by an active read. */
export interface TaskSurfacePendingSubmission {
  readonly submissionId: TaskSurfaceSubmissionId
  readonly messageId: MessageId
  readonly phase: TaskSurfaceSubmissionPhase
}

/** Request for a read of one exact active occurrence. */
export interface GetActiveTaskSurfaceRequest {
  readonly sessionId: SessionId
  readonly surfaceId: TaskSurfaceId
}

/** Read result for the stage-one, read-only active-occurrence contract. */
export type GetActiveTaskSurfaceResult =
  | {
    readonly active: true
    readonly callId: CallId
    readonly surfaceId: TaskSurfaceId
    readonly model: TaskSurfaceModelV1
    readonly pending: TaskSurfacePendingSubmission | null
  }
  | { readonly active: false; readonly reason: 'not-open' }

/** Host capability used by the Web Dock to recover an active occurrence. */
export interface TaskSurfaceActiveReader {
  getActive(input: GetActiveTaskSurfaceRequest): Promise<GetActiveTaskSurfaceResult>
}

/** Correlation carried by a submitted ordinary user message. */
export interface TaskSurfaceCorrelation {
  readonly version: 1
  readonly submissionId: TaskSurfaceSubmissionId
  readonly callId: CallId
  readonly surfaceId: TaskSurfaceId
  readonly values: Readonly<Record<string, JsonValue>>
}

/** Input accepted by the future submission transport operation. */
export interface SubmitTaskSurfaceRequest {
  readonly sessionId: SessionId
  readonly surfaceId: TaskSurfaceId
  readonly submissionId: TaskSurfaceSubmissionId
  readonly values: Readonly<Record<string, JsonValue>>
  readonly note?: string
}

/** Input accepted by the future dismissal transport operation. */
export interface DismissTaskSurfaceRequest {
  readonly sessionId: SessionId
  readonly surfaceId: TaskSurfaceId
  readonly dismissalId: TaskSurfaceDismissalId
}

/** Canonical summary values used when a submission becomes a visible message. */
export interface TaskSurfaceSubmissionSummary {
  readonly title: string
  readonly values: TaskSurfaceValues
  readonly note?: string
}

/** Markdown rendering policy required by every Task Surface renderer. */
export interface TaskSurfaceMarkdownPolicy {
  readonly remoteImages: 'alt-only'
  readonly rawHtml: 'omit'
  readonly embeddedMedia: 'omit'
  readonly automaticLinkPreviews: false
  readonly linksRequireUserActivation: true
  readonly allowedLinkProtocols: readonly ['http:', 'https:']
}

/** One Task Surface event that closes the active occurrence without a turn. */
export interface TaskSurfaceDismissedEventData {
  readonly kind: 'task-surface/dismissed'
  readonly version: 1
  readonly surfaceId: TaskSurfaceId
  readonly dismissalId: TaskSurfaceDismissalId
}

declare module '@deepseek-ai/dsh-session-projection/types' {
  interface SessionProjectionMap {
    /** Current open Task Surface occurrence, or null after bypass/dismissal. */
    'task-surface': TaskSurfaceProjection
  }
}

/** Stable session event extension for an accepted dismissal. */
declare module '@deepseek-ai/dsh-session/types' {
  interface SessionEventMap {
    /** Closes one active Task Surface without admitting a user turn. */
    'task-surface/dismissed': TaskSurfaceDismissedEventData
  }
}
