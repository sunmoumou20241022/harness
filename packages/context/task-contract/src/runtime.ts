/** Runtime constructors and version constants for immutable task contracts. */

import type { TaskContractId as TaskContractIdType } from './types.ts'

/** Version of the `task/contract` durable payload. */
export const TASK_CONTRACT_VERSION = 1

/**
 * Brand one task-contract identifier.
 * @param id - opaque task-contract identifier.
 * @returns the same string with its compile-time task-contract brand.
 */
export function TaskContractId(id: string): TaskContractIdType {
  return id as TaskContractIdType
}
