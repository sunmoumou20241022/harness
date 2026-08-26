/** `task-surface` namespace dictionaries for the transcript card. */

/** Dictionary namespace owned by this plugin. */
export const NS = 'task-surface'

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'card.state.running': '等待结果',
  'card.state.submitted': '已提交',
  'card.submit.failed': '提交失败',
  'card.fields': '字段',
  'field.required': '必填',
  'field.order.up': '上移',
  'field.order.down': '下移',
  'card.invalid': '存在未通过校验的字段，无法提交。',
  'card.unavailable': '该任务面板当前不可用。',
} satisfies Record<string, string>

/** The task-surface namespace key union. */
export type TaskSurfaceKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  'card.state.running': 'Waiting for the result',
  'card.state.submitted': 'Submitted',
  'card.submit.failed': 'Submission failed',
  'card.fields': 'Fields',
  'field.required': 'required',
  'field.order.up': 'Move up',
  'field.order.down': 'Move down',
  'card.invalid': 'Some fields failed validation and cannot be submitted.',
  'card.unavailable': 'This Task Surface is not available right now.',
} satisfies Record<TaskSurfaceKey, string>
