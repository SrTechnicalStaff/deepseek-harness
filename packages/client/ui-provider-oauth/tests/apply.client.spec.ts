/** What the browser half registers, and that it all leaves with the fiber. */

import { Context } from '@deepseek-ai/cordis'
import { act } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SlotRegistry } from '@deepseek-ai/dsh-client-ui-renderer/client'
import { LocaleRuntime } from '@deepseek-ai/dsh-client-locale/client'
import { TestRemote } from '@deepseek-ai/dsh-client-test-runtime'
import { apply, inject, LLM_PI_AI_NS } from '@deepseek-ai/dsh-client-ui-provider-oauth/client'
import type { ProviderCardOAuthInjected } from '@deepseek-ai/dsh-client-ui-provider-oauth/client'
import type { ProviderOAuthState } from '../src/client/store.ts'

/** A browser root with the slot registry, locale, and a stub authorization Remote. */
async function bench() {
  const ctx = new Context()
  await ctx.plugin(SlotRegistry).await()
  declareRoot(ctx.get('slots') as SlotRegistry)
  const locale = new LocaleRuntime(ctx)
  locale.setLocale('zh')
  ctx.provide('locale', locale)
  const wire = {
    list: () => Promise.resolve({ ok: true as const, value: [] }),
    status: () => Promise.resolve({ ok: true as const, value: { recordConfigured: false } }),
    begin: () => Promise.resolve({ ok: true as const, value: { started: true as const } }),
    cancel: () => Promise.resolve({ ok: true as const, value: undefined }),
    respond: () => Promise.resolve({ ok: true as const, value: { answered: true as const } }),
    signOut: () => Promise.resolve({ ok: true as const, value: undefined }),
  }
  const remote = new TestRemote(ctx, { authorization: wire })
  await ctx.plugin({ inject: [...inject], apply }).await()
  return { ctx, slots: ctx.get('slots') as SlotRegistry, remote, wire }
}

/** Declare the root ownership chain, as the shell's ui-renderer does. */
function declareRoot(slots: SlotRegistry): void {
  slots.register({
    name: 'root',
    children: { 'settings.section': { kind: 'list', scope: 'root' } },
  } as never, () => null)
}

/** Declare the models section and its provider-card seat, as ui-settings-models does. */
function declareModelsSection(slots: SlotRegistry): () => void {
  return slots.register({
    name: 'settings.section',
    id: 'models',
    children: { 'settings.models.provider-card': { kind: 'keyed', scope: 'root' } },
  } as never, () => null)
}

describe('ui-provider-oauth apply', () => {
  it('declares the services it uses', () => {
    expect(inject).toEqual(['slots', 'locale', 'remote', 'remote.authorization'])
  })

  it('registers one provider-card occupant keyed on the pi-ai settings namespace', async () => {
    const { slots } = await bench()
    declareModelsSection(slots)

    expect(slots.spec('settings.models.provider-card')).toMatchObject({ kind: 'keyed', scope: 'root' })
    const [entry] = slots.entries('settings.models.provider-card')
    expect(entry?.options).toMatchObject({ key: LLM_PI_AI_NS })
  })

  it('injects a snapshot store and bound copy per card', async () => {
    const { slots } = await bench()
    declareModelsSection(slots)

    const entry = slots.entries('settings.models.provider-card')[0]
    const face = (entry?.inject as unknown as () => ProviderCardOAuthInjected)()
    expect(face.controller).toBeDefined()
    const state = face.hooks.oauth.getSnapshot()
    expect(state.status).toBe('idle')
    expect(face.t('signIn')).toBe('登录')
  })

  it('drives the store from the forwarded attempt events, this tab only', async () => {
    const { slots, remote } = await bench()
    declareModelsSection(slots)

    const entry = slots.entries('settings.models.provider-card')[0]
    const face = (entry?.inject as unknown as () => ProviderCardOAuthInjected)()
    const select = (): ProviderOAuthState => face.hooks.oauth.getSnapshot()
    // The card starts no attempt here; events for an attempt this tab never
    // started must not be folded (nothing matches, so the maps stay empty).
    remote.emit('authorization/notice', [{ key: 'llm-pi-ai/openai-codex', attemptId: 'other', notice: { message: 'x' } }])
    remote.emit('authorization/prompt', [{
      key: 'llm-pi-ai/openai-codex', attemptId: 'other', promptId: 'p', prompt: { kind: 'text', message: 'q' },
    }])
    expect(select().notices.has('llm-pi-ai/openai-codex')).toBe(false)
    expect(select().prompts.has('llm-pi-ai/openai-codex')).toBe(false)
  })

  it('folds a settled attempt and withdraws listeners and registrations with the fiber', async () => {
    const { ctx, slots, remote } = await bench()
    declareModelsSection(slots)

    const entry = slots.entries('settings.models.provider-card')[0]
    const face = (entry?.inject as unknown as () => ProviderCardOAuthInjected)()
    const select = (): ProviderOAuthState => face.hooks.oauth.getSnapshot()
    // Drive the tab's own attempt and its settlement through the forwarded
    // events, then dispose the browser fiber and watch the registration leave.
    await act(async () => {
      await face.controller.begin('llm-pi-ai/openai-codex', undefined)
    })
    const attemptId = select().attempts.get('llm-pi-ai/openai-codex') ?? ''
    remote.emit('authorization/notice', [{
      key: 'llm-pi-ai/openai-codex', attemptId, notice: { message: 'open a page' },
    }])
    remote.emit('authorization/prompt', [{
      key: 'llm-pi-ai/openai-codex', attemptId, promptId: 'p', prompt: { kind: 'text', message: 'q' },
    }])
    expect(select().notices.get('llm-pi-ai/openai-codex')).toHaveLength(1)
    expect(select().prompts.get('llm-pi-ai/openai-codex')?.promptId).toBe('p')
    remote.emit('authorization/settled', ['llm-pi-ai/openai-codex', 'authorized'])
    await act(async () => { await new Promise<void>(resolve => setTimeout(resolve, 0)) })
    expect(select().attempts.has('llm-pi-ai/openai-codex')).toBe(false)

    // Disposing the root fiber runs the effect cleanups that withdraw the
    // forwarded-event listeners and the slot registration.
    await ctx.fiber.dispose()
    expect(slots.entries('settings.models.provider-card')).toHaveLength(0)
  })
})
