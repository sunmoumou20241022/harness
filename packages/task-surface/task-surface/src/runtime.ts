/** Runtime branding helpers for Task Surface identifiers. @module @deepseek-ai/dsh-task-surface/runtime */

import type { TaskSurfaceDismissalId, TaskSurfaceId, TaskSurfaceSubmissionId } from './types.ts'

/** Protocol version carried by Task Surface models and presentation metadata. */
export const TASK_SURFACE_VERSION = 1

/** Brand one host-issued Task Surface id without changing its runtime string.
 * @param value - validated identifier text.
 * @returns the opaque Task Surface identifier.
 */
export function TaskSurfaceId(value: string): TaskSurfaceId {
  return value as TaskSurfaceId
}

/** Brand one client-issued or host-observed submission id.
 * @param value - validated identifier text.
 * @returns the opaque Task Surface submission identifier.
 */
export function TaskSurfaceSubmissionId(value: string): TaskSurfaceSubmissionId {
  return value as TaskSurfaceSubmissionId
}

/** Brand one client-issued or host-observed dismissal id.
 * @param value - validated identifier text.
 * @returns the opaque Task Surface dismissal identifier.
 */
export function TaskSurfaceDismissalId(value: string): TaskSurfaceDismissalId {
  return value as TaskSurfaceDismissalId
}

/** Compile-time-only assertion that the ID brands remain opaque. */
type _TaskSurfaceBrands = [TaskSurfaceId, TaskSurfaceSubmissionId, TaskSurfaceDismissalId]
void (undefined as unknown as _TaskSurfaceBrands)
