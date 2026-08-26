/** Public browser-safe Task Surface domain entry point. @module @deepseek-ai/dsh-task-surface */

import type { Context } from '@deepseek-ai/cordis'
import '@deepseek-ai/dsh-session-projection'
import { z as zod } from 'zod'
import type { ZodType } from 'zod'
import {
  applyTaskSurfaceProjection,
  emptyTaskSurfaceProjection,
} from './projection.ts'
import type { TaskSurfaceProjection } from './types.ts'

export type * from './types.ts'
export type * from './domain.ts'
export {
  TASK_SURFACE_VERSION,
  TaskSurfaceDismissalId,
  TaskSurfaceId,
  TaskSurfaceSubmissionId,
} from './runtime.ts'
export {
  DEFAULT_TASK_SURFACE_LIMITS,
  TASK_SURFACE_MARKDOWN_POLICY,
  assertTaskSurfaceMarkdownUrl,
  decodeTaskSurfaceDismissed,
  decodeTaskSurfaceModel,
  decodeTaskSurfacePresentationMeta,
  formatTaskSurfaceSubmission,
  isTaskSurfaceMarkdownUrl,
  normalizeTaskSurfaceDismissalId,
  normalizeTaskSurfaceId,
  normalizeTaskSurfaceModel,
  normalizeTaskSurfaceSubmission,
  normalizeTaskSurfaceSubmissionId,
  normalizeTaskSurfaceValues,
} from './parser.ts'
export {
  applyTaskSurfaceEvent,
  applyTaskSurfaceProjection,
  emptyTaskSurfaceProjection,
  foldTaskSurface,
} from './projection.ts'
export { TaskSurfaceError } from './domain.ts'

/** Cordis plugin name. */
export const name = 'task-surface'
/** The active-occurrence projection is the plugin's host-side contribution. */
export const inject = ['sessionProjections']

const taskSurfaceProjectionSchema: ZodType<TaskSurfaceProjection> = zod.object({
  active: zod.union([
    zod.object({ callId: zod.string().min(1), surfaceId: zod.string().min(1) }),
    zod.null(),
  ]),
}) as ZodType<TaskSurfaceProjection>

/**
 * Register the active Task Surface projection unit.
 * @param ctx - context carrying the session-projection registry.
 * @returns nothing; the registry disposer is owned by the plugin fiber.
 */
export function apply(ctx: Context): void {
  ctx.sessionProjections.register({
    key: 'task-surface',
    schema: taskSurfaceProjectionSchema,
    init: emptyTaskSurfaceProjection,
    apply: applyTaskSurfaceProjection,
    view: (state: TaskSurfaceProjection) => state,
    stateVersion: 1,
  })
}
