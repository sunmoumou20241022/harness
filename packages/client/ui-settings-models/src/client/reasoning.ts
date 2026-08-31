/**
 * The per-model reasoning-effort vocabulary shared by the model-row editors.
 *
 * `llm-pi-ai`'s profile schema accepts a `reasoningEfforts` dict on every
 * `models` entry — keys are the offered thinking levels, values the wire
 * spellings dispatch sends (`off: null` means "supported, send nothing"). A
 * hand-declared model starts with nothing declared, which reads as a
 * non-reasoning model everywhere downstream, so this module also carries the
 * preset shapes the editor's select writes.
 */

/** Every thinking level, in escalation order. */
export const THINKING_LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const

export type ThinkingLevel = (typeof THINKING_LEVELS)[number]

/** Wire spellings for one declared level; `null` is legal only on `off`. */
export type EffortDict = Partial<Record<ThinkingLevel, string | null>>

/**
 * The "standard" preset: OpenAI's canonical three levels plus an off that
 * sends nothing — what an OpenAI-compatible gateway expects by default.
 */
export const STANDARD_EFFORTS: Readonly<Record<string, string | null>> = {
  off: null,
  low: 'low',
  medium: 'medium',
  high: 'high',
}

/** Which arm of the editor's reasoning select one drafted row renders. */
export type EffortPreset = 'unset' | 'disabled' | 'standard' | 'custom'

/** Classify one row's stored `reasoningEfforts` into the select's value. */
export function effortPreset(model: Readonly<Record<string, unknown>>): EffortPreset {
  const efforts = model['reasoningEfforts']
  if (efforts === undefined) return 'unset'
  if (efforts === false) return 'disabled'
  if (isStandardEfforts(efforts)) return 'standard'
  return 'custom'
}

function isStandardEfforts(value: unknown): boolean {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return false
  const entries = Object.entries(value)
  if (entries.length !== Object.keys(STANDARD_EFFORTS).length) return false
  return entries.every(([level, wire]) => STANDARD_EFFORTS[level] === wire)
}

/** Read one row back into the editor's dict shape, tolerating hand-written YAML. */
export function effortDict(model: Readonly<Record<string, unknown>>): EffortDict {
  const efforts = model['reasoningEfforts']
  if (typeof efforts !== 'object' || efforts === null || Array.isArray(efforts)) return {}
  return efforts as EffortDict
}

/**
 * Validate one row's declared efforts. Returns a copy-key naming the failure,
 * or `undefined` when the declaration (or its absence) is writable.
 */
export function validateEfforts(
  value: unknown,
): 'modelReasoningInvalid' | 'modelReasoningWireRequired' | 'modelReasoningEmpty' | undefined {
  if (value === undefined || value === false) return undefined
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return 'modelReasoningInvalid'
  }
  let thinking = false
  for (const [level, wire] of Object.entries(value)) {
    if (!THINKING_LEVELS.includes(level as ThinkingLevel)) return 'modelReasoningInvalid'
    if (wire === null) {
      if (level !== 'off') return 'modelReasoningWireRequired'
      continue
    }
    if (typeof wire !== 'string' || wire.length === 0) return 'modelReasoningWireRequired'
    if (level !== 'off') thinking = true
  }
  if (!thinking) return 'modelReasoningEmpty'
  return undefined
}
