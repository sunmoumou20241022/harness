/** Host-side Task Surface vocabulary and service boundary. @module @deepseek-ai/dsh-task-surface/domain */

import type {
  DismissTaskSurfaceRequest,
  GetActiveTaskSurfaceResult,
  SubmitTaskSurfaceRequest,
  TaskSurfaceActiveReader,
  TaskSurfaceDismissedEventData,
} from './types.ts'

/** Stable failure classifications shared by parser and host reads. */
export type TaskSurfaceErrorCode =
  | 'TASK_SURFACE_INVALID_MODEL'
  | 'TASK_SURFACE_UNSUPPORTED_VERSION'
  | 'TASK_SURFACE_LIMIT_EXCEEDED'
  | 'TASK_SURFACE_INVALID_VALUES'
  | 'TASK_SURFACE_INVALID_URL'
  | 'TASK_SURFACE_NOT_OPEN'
  | 'TASK_SURFACE_ALREADY_OPEN'
  | 'TASK_SURFACE_STALE'
  | 'TASK_SURFACE_SUBMISSION_PENDING'

/** Host service read surface for stage one; mutation methods arrive with admission. */
export interface TaskSurfaceService extends TaskSurfaceActiveReader {
  readonly submit?: (input: SubmitTaskSurfaceRequest) => Promise<unknown>
  readonly dismiss?: (input: DismissTaskSurfaceRequest) => Promise<unknown>
}

/** Durable event payload accepted by the strict dismissal decoder. */
export type TaskSurfaceEventData = TaskSurfaceDismissedEventData

/** Error raised when a model, value, or URL violates the Task Surface contract. */
export class TaskSurfaceError extends Error {
  /** Stable machine-readable classification for this failure. */
  readonly code: TaskSurfaceErrorCode
  /** Optional path to the invalid value. */
  readonly path?: string

  constructor(message: string, code: TaskSurfaceErrorCode, path?: string) {
    super(message)
    this.name = 'TaskSurfaceError'
    this.code = code
    if (path !== undefined) this.path = path
  }
}

/** Type-only helper for consumers that need to retain the read result explicitly. */
export type TaskSurfaceReadResult = GetActiveTaskSurfaceResult
