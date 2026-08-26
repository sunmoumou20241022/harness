/** Browser-facing type and parser entry point. @module @deepseek-ai/dsh-task-surface/client */

export type * from './types.ts'
export {
  DEFAULT_TASK_SURFACE_LIMITS,
  TASK_SURFACE_MARKDOWN_POLICY,
  decodeTaskSurfaceDismissed,
  decodeTaskSurfaceModel,
  decodeTaskSurfacePresentationMeta,
  formatTaskSurfaceSubmission,
  normalizeTaskSurfaceModel,
  normalizeTaskSurfaceSubmission,
  normalizeTaskSurfaceValues,
} from './parser.ts'
