/**
 * skills domain contract: catalog lookup plus user-root Skill document editing.
 * Clients address documents by Skill name and opaque revision only; the Host and
 * provider retain filesystem ownership and path safety.
 */

import type { SessionId } from '@deepseek-ai/dsh-session/types'
import type { RpcRequest, RpcResponse } from './rpc.ts'

/** Skill catalog row (wire projection of the host SkillSummary; provider/source vocabulary stays host-side). */
export interface SkillEntry {
  /** Kebab-case identifier the user references as `/name` in the composer. */
  readonly name: string
  /** Short routing description. */
  readonly description: string
  /** Optional extra routing guidance. */
  readonly whenToUse?: string
  /** False marks a user-only skill (`disable-model-invocation`): invocable here, absent from the model catalog. */
  readonly modelInvocable: boolean
}

/** User-owned Skill document source exposed to configuration surfaces. */
export type EditableSkillSource = 'user-dsh' | 'user-agents'

/** Skill metadata and invocation controls for a user-editable document. */
export interface EditableSkillEntry {
  /** Kebab-case Skill name used to address the document. */
  readonly name: string
  /** Frontmatter description. */
  readonly description: string
  /** Optional routing guidance from frontmatter. */
  readonly whenToUse?: string
  /** Whether the document is available to model-facing consumers. */
  readonly modelInvocable: boolean
  /** Whether the document is available to human-facing consumers. */
  readonly userInvocable: boolean
  /** User root containing the document. */
  readonly source: EditableSkillSource
}

/** Complete Markdown document returned by an editor read or update. */
export interface EditableSkillDocument extends EditableSkillEntry {
  /** Complete Markdown source, including YAML frontmatter. */
  readonly content: string
  /** Opaque filesystem revision required by update. */
  readonly revision: string
}

/**
 * Skill-domain unary methods (the map key skill.* of RpcMethodMap). Listing is
 * addressed by session; editing is user-root-only and never accepts a path.
 */
export interface SkillsApi {
  /** Lists the user-invocable skill catalog for the session's project. */
  list(request: RpcRequest<{ sessionId: SessionId }>): Promise<RpcResponse<{ skills: readonly SkillEntry[] }>>
  /** Lists valid Skill documents in the configured writable user roots. */
  listEditable(request: RpcRequest<{}>, signal: AbortSignal): Promise<RpcResponse<{ skills: readonly EditableSkillEntry[] }>>
  /** Reads one user-owned Skill document by name. */
  read(request: RpcRequest<{ name: string }>, signal: AbortSignal): Promise<RpcResponse<EditableSkillDocument>>
  /** Replaces one user-owned Skill document under its read revision. */
  update(
    request: RpcRequest<{ name: string; content: string; expectedRevision: string }>,
    signal: AbortSignal,
  ): Promise<RpcResponse<EditableSkillDocument>>
}
