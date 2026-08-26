/**
 * skills domain zod schemas (names derived from map keys). Payload schemas
 * accept names, document text, and opaque revisions; no filesystem path crosses
 * this layer.
 */

import { z } from 'zod'
import type { RequestPayload, ResponseValue } from './rpc-map.ts'
import type { Wire } from './rpc.schema.ts'
import { sessionIdSchema } from './sessions.schema.ts'
import type { EditableSkillDocument, EditableSkillEntry, SkillEntry } from './skills.ts'

/** SkillEntry row of skill.list. */
export const skillEntrySchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  whenToUse: z.string().optional(),
  modelInvocable: z.boolean(),
}) satisfies z.ZodType<Wire<SkillEntry>>

/** skill.list request payload. */
export const skillListRequestSchema = z.object({
  sessionId: sessionIdSchema,
}) satisfies z.ZodType<Wire<RequestPayload<'skill.list'>>>

/** skill.list response value. */
export const skillListValueSchema = z.object({
  skills: z.array(skillEntrySchema),
}) satisfies z.ZodType<Wire<ResponseValue<'skill.list'>>>

/** Editable Skill metadata row. */
export const editableSkillEntrySchema = z.object({
  name: z.string().min(1),
  description: z.string(),
  whenToUse: z.string().optional(),
  modelInvocable: z.boolean(),
  userInvocable: z.boolean(),
  source: z.union([z.literal('user-dsh'), z.literal('user-agents')]),
}) satisfies z.ZodType<Wire<EditableSkillEntry>>

/** Complete editable Skill document. */
export const editableSkillDocumentSchema = editableSkillEntrySchema.extend({
  content: z.string(),
  revision: z.string().min(1),
}) satisfies z.ZodType<Wire<EditableSkillDocument>>

/** skill.listEditable request payload. */
export const skillListEditableRequestSchema = z.object({
}) satisfies z.ZodType<Wire<RequestPayload<'skill.listEditable'>>>

/** skill.listEditable response value. */
export const skillListEditableValueSchema = z.object({
  skills: z.array(editableSkillEntrySchema),
}) satisfies z.ZodType<Wire<ResponseValue<'skill.listEditable'>>>

/** skill.read request payload. */
export const skillReadRequestSchema = z.object({
  name: z.string().min(1),
}) satisfies z.ZodType<Wire<RequestPayload<'skill.read'>>>

/** skill.read response value. */
export const skillReadValueSchema = editableSkillDocumentSchema satisfies z.ZodType<Wire<ResponseValue<'skill.read'>>>

/** skill.update request payload. */
export const skillUpdateRequestSchema = z.object({
  name: z.string().min(1),
  content: z.string(),
  expectedRevision: z.string().min(1),
}) satisfies z.ZodType<Wire<RequestPayload<'skill.update'>>>

/** skill.update response value. */
export const skillUpdateValueSchema = editableSkillDocumentSchema satisfies z.ZodType<Wire<ResponseValue<'skill.update'>>>
