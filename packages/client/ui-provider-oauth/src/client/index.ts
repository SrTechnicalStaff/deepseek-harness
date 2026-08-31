/**
 * Provider-card sign-in surface, browser half: one registration into the
 * `settings.models.provider-card` slot keyed by the pi-ai settings namespace,
 * rendering sign-in state and controls on every pi-ai provider card, plus the
 * in-flight attempt panel that shows notices, puts prompts to the human, and
 * forwards answers and cancellation back to the Host.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
// Type-only: pulls the locale plugin's Context merge (ctx.locale).
import type {} from '@deepseek-ai/dsh-client-locale/client'
// Type-only: pulls the renderer's Context merge (ctx.slots) and SlotMap.
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
// Type-only: pulls the shell's SlotMap merge for the provider-card seat types.
import type {} from '@deepseek-ai/dsh-client-ui-settings-models/client'
// Type-only: pulls the ctx.remote merge and the forwarded-event key face.
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import { ProviderCardOAuth } from './ProviderCardOAuth.tsx'
import type { ProviderCardOAuthInjected } from './ProviderCardOAuth.tsx'
import { ProviderOAuthStore } from './store.ts'
import { en, zh, type ProviderOAuthKey } from './locales.ts'

/** Dictionary namespace owned by this plugin. */
export const NS = 'settings.models.provider-oauth'

/** The adapter-family namespace this seat registers under. */
export const LLM_PI_AI_NS = 'llm-pi-ai'

/** The native OpenAI Codex adapter's settings namespace. */
export const LLM_OPENAI_CODEX_NS = 'llm-openai-codex'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** The provider-card sign-in surface copy. */
    'settings.models.provider-oauth': ProviderOAuthKey
  }
}

export type { ProviderCardOAuthInjected, ProviderCardOAuthProps } from './ProviderCardOAuth.tsx'
export type { ProviderOAuthState, ProviderOAuthStore, ProviderOAuthWire } from './store.ts'
export type { ProviderOAuthKey } from './locales.ts'

/** Required services (cordis fiber inject). */
export const inject = ['slots', 'locale', 'remote', 'remote.authorization']

/**
 * Mount the sign-in surface on the Models page provider cards.
 * @param ctx - the browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ui-provider-oauth: dictionaries')
  const controller = new ProviderOAuthStore(ctx.remote.authorization)
  const injected = (): ProviderCardOAuthInjected => ({
    controller,
    hooks: { oauth: controller.store },
    t: ctx.locale.bind(NS),
  })

  // The attempt conversation rides the forwarded events: notices and prompts
  // arrive for this tab's own attempt only, settlements clear it and refetch
  // the card's stored-record state.
  ctx.effect(() => {
    const disposers = [
      ctx.remote.$on('authorization/notice', (event) => { controller.notice(event) }),
      ctx.remote.$on('authorization/prompt', (event) => { controller.prompt(event) }),
      ctx.remote.$on('authorization/settled', (key, settlement) => {
        controller.settled(key, settlement)
      }),
    ]
    return () => {
      for (const dispose of disposers) dispose()
    }
  }, 'ui-provider-oauth: attempt events')

  ctx.slots.inject('settings.models.provider-card', () => ctx.slots.register({
    name: 'settings.models.provider-card',
    key: LLM_PI_AI_NS,
    inject: injected,
  }, ProviderCardOAuth))
  // The native OpenAI Codex adapter owns its own settings namespace; its
  // provider cards get the same sign-in control through its own keyed cell.
  ctx.slots.inject('settings.models.provider-card', () => ctx.slots.register({
    name: 'settings.models.provider-card',
    key: LLM_OPENAI_CODEX_NS,
    inject: injected,
  }, ProviderCardOAuth))
}
