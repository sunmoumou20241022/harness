/**
 * Task Surface renderer plugin, browser half: owns the keyed
 * `dsh/task-surface` toolview seat. Dispatch keys on the decoded
 * presentation-meta kind rather than any wire tool name — every tool that can
 * carry a surface routes here through ui-tool's meta-aware dispatchKey. The
 * card renders only the frozen model carried by the settled call's durable
 * result metadata; the single injected business verb posts one ordinary user
 * message built by the domain formatter, whose admission closes the active
 * occurrence host-side (the projection's universal `user/message` rule). This
 * plugin owns no store and listens to no events: replay stability comes from
 * rendering the durable slice alone.
 */
import type { ClientContext } from '@deepseek-ai/dsh-client-runtime/client'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
import { TaskSurfaceCard, type TaskSurfaceSubmit } from './TaskSurfaceCard.tsx'
import { en, NS, zh, type TaskSurfaceKey } from './locales.ts'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The Task Surface transcript card's copy. */
    'task-surface': TaskSurfaceKey
  }
}

/** Required services: slot registry, session bindings, and copy. */
export const inject = ['slots', 'sessions', 'locale']

/** Fallback failure text when the owning session binding has already gone. */
const SESSION_GONE = 'the owning session is no longer available'

/**
 * Client plugin body: register dictionaries and the keyed toolview with its
 * per-session submit verb.
 * @param ctx - client root context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-task-surface: dictionaries')
  const sessions = ctx.sessions
  ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
    name: 'tool.call.toolview',
    key: 'dsh/task-surface',
    locale: NS,
    inject: (sessionId): TaskSurfaceSubmit => ({
      submitPrompt: async (text) => {
        const face = sessions.binding(sessionId)?.session
        if (face === undefined) return { ok: false, message: SESSION_GONE }
        try {
          const result = await face.prompt([{ type: 'text', text }], 'queue')
          return result.ok ? { ok: true } : { ok: false, message: result.error.message }
        } catch (error) {
          // Assembly faults still reject (RpcResult covers business errors
          // only); fold them so the card's inline status stays the single
          // failure surface.
          return { ok: false, message: error instanceof Error ? error.message : String(error) }
        }
      },
    }),
  }, TaskSurfaceCard))
}
