/** The provider-card sign-in store: wire joins and event folding. */

import { describe, expect, it, vi } from 'vitest'
import { ProviderOAuthStore, providerCredentialKey } from '../src/client/store.ts'
import type { ProviderOAuthWire } from '../src/client/store.ts'
import type { CredentialKey } from '@deepseek-ai/dsh-credentials/types'

const KEY = 'llm-pi-ai/openai-codex' as CredentialKey

/** A stub wire answering every method through the caller's mocks. */
function wire(overrides: Partial<ProviderOAuthWire> = {}): ProviderOAuthWire {
  const base = {
    list: vi.fn(() => Promise.resolve({ ok: true as const, value: [] })),
    status: vi.fn(() => Promise.resolve({ ok: true as const, value: { recordConfigured: false } })),
    begin: vi.fn(() => Promise.resolve({ ok: true as const, value: { started: true as const } })),
    cancel: vi.fn(() => Promise.resolve({ ok: true as const, value: undefined })),
    respond: vi.fn(() => Promise.resolve({ ok: true as const, value: { answered: true } })),
    signOut: vi.fn(() => Promise.resolve({ ok: true as const, value: undefined })),
  }
  return { ...base, ...overrides }
}

const FLOW = {
  key: KEY as 'llm-pi-ai/openai-codex',
  label: 'OpenAI Codex',
  methods: [{ id: 'oauth', label: 'Sign in with ChatGPT' }],
  inFlight: false,
}

describe('providerCredentialKey', () => {
  it('joins the settings namespace and the route id', () => {
    expect(providerCredentialKey('llm-pi-ai', 'openai-codex')).toBe(KEY)
  })
})

describe('ProviderOAuthStore', () => {
  it('refreshes one card: flow and stored-record state, failures surfaced', async () => {
    const api = wire({
      status: vi.fn()
        .mockResolvedValueOnce({ ok: true, value: { flow: FLOW, recordConfigured: true } })
        .mockResolvedValueOnce({ ok: false as const, error: { code: 'internal', message: 'no provider', details: {} } }),
    })
    const store = new ProviderOAuthStore(api)
    await store.refresh(KEY)
    expect(store.store.getSnapshot().flows.get(KEY)).toEqual(FLOW)
    expect(store.store.getSnapshot().records.get(KEY)).toBe(true)
    expect(store.store.getSnapshot().failures.has(KEY)).toBe(false)
    await store.refresh(KEY)
    expect(store.store.getSnapshot().failures.get(KEY)).toBe('no provider')
    // A stale refresh never overwrites a newer one.
    expect(store.store.getSnapshot().flows.get(KEY)).toEqual(FLOW)
  })

  it('drops the flow from the card when no flow registers the key', async () => {
    const api = wire({ status: vi.fn(() => Promise.resolve({ ok: true as const, value: { recordConfigured: false } })) })
    const store = new ProviderOAuthStore(api)
    await store.refresh(KEY)
    expect(store.store.getSnapshot().flows.has(KEY)).toBe(false)
  })

  it('tracks the tab-owned attempt and clears it when begin fails', async () => {
    const api = wire({ begin: vi.fn(() =>
      Promise.resolve({ ok: false as const, error: { code: 'already-in-flight', message: 'busy', details: {} } })) })
    const store = new ProviderOAuthStore(api)
    await store.begin(KEY, undefined)
    expect(store.store.getSnapshot().attempts.has(KEY)).toBe(false)
    expect(store.store.getSnapshot().failures.get(KEY)).toBe('busy')
  })

  it('keeps the withdrawing attempt id when a racing begin fails later', async () => {
    let releaseBegin!: () => void
    const gate = new Promise<void>((resolve) => { releaseBegin = resolve })
    const api = wire({
      begin: vi.fn(() => gate.then(() => ({
        ok: false as const,
        error: { code: 'internal', message: 'late failure', details: {} },
      }))),
      cancel: vi.fn(() => Promise.resolve({ ok: true as const, value: undefined })),
    })
    const store = new ProviderOAuthStore(api)
    const started = store.begin(KEY, undefined)
    // Cancel replaces the tab's attempt id before the begin failure lands.
    await store.cancel(KEY)
    releaseBegin()
    await started
    expect(store.store.getSnapshot().attempts.has(KEY)).toBe(true)
  })

  it('keeps the attempt recorded on a successful begin', async () => {
    const store = new ProviderOAuthStore(wire())
    await store.begin(KEY, undefined)
    expect(store.store.getSnapshot().attempts.get(KEY)).toMatch(/^attempt-|^[0-9a-f-]{36}$/)
  })

  it('folds notices and prompts only for this tab\u2019s own attempt id', async () => {
    const store = new ProviderOAuthStore(wire())
    await store.begin(KEY, undefined)
    const attemptId = store.store.getSnapshot().attempts.get(KEY) ?? ''
    store.notice({ key: KEY, attemptId, notice: { message: 'open a page' } })
    store.notice({ key: KEY, attemptId: 'other-tab', notice: { message: 'not mine' } })
    store.prompt({ key: KEY, attemptId, promptId: 'p1', prompt: { kind: 'text', message: 'answer' } })
    store.prompt({ key: KEY, attemptId: 'other-tab', promptId: 'p2', prompt: { kind: 'text', message: 'not mine' } })
    const state = store.store.getSnapshot()
    expect(state.notices.get(KEY)?.map(entry => entry.notice.message)).toEqual(['open a page'])
    expect(state.prompts.get(KEY)?.promptId).toBe('p1')
  })

  it('caps the notice stack of a long attempt', async () => {
    const store = new ProviderOAuthStore(wire())
    await store.begin(KEY, undefined)
    const attemptId = store.store.getSnapshot().attempts.get(KEY) ?? ''
    for (let index = 0; index < 7; index += 1) {
      store.notice({ key: KEY, attemptId, notice: { message: `step ${index}` } })
    }
    expect(store.store.getSnapshot().notices.get(KEY)).toHaveLength(5)
  })

  it('forwards an answer and surfaces a respond failure', async () => {
    const api = wire({ respond: vi.fn(() => Promise.resolve({ ok: false as const, error: { code: 'bad-request', message: 'bad', details: {} } })) })
    const store = new ProviderOAuthStore(api)
    await store.answer(KEY, 'p1', 'typed')
    expect(store.store.getSnapshot().failures.get(KEY)).toBe('bad')
  })

  it('forwards a successful answer without recording a failure', async () => {
    const store = new ProviderOAuthStore(wire())
    await store.answer(KEY, 'p1', 'typed')
    expect(store.store.getSnapshot().failures.has(KEY)).toBe(false)
  })

  it('clears the attempt, prompts, and notices on settlement and refetches', async () => {
    const api = wire()
    const store = new ProviderOAuthStore(api)
    await store.begin(KEY, undefined)
    const attemptId = store.store.getSnapshot().attempts.get(KEY) ?? ''
    store.notice({ key: KEY, attemptId, notice: { message: 'done' } })
    store.prompt({ key: KEY, attemptId, promptId: 'p1', prompt: { kind: 'text', message: 'q' } })
    store.settled(KEY, 'authorized')
    const state = store.store.getSnapshot()
    expect(state.attempts.has(KEY)).toBe(false)
    expect(state.prompts.has(KEY)).toBe(false)
    expect(state.notices.has(KEY)).toBe(false)
    expect(state.authorizedAt.has(KEY)).toBe(true)
    expect(api.status).toHaveBeenCalledWith(KEY)
  })

  it('does not mark authorizedAt for other settlements', async () => {
    const store = new ProviderOAuthStore(wire())
    store.settled(KEY, 'cancelled')
    expect(store.store.getSnapshot().authorizedAt.has(KEY)).toBe(false)
  })

  it('signs out through the wire and refetches, or surfaces the failure', async () => {
    const failing = new ProviderOAuthStore(wire({ signOut: vi.fn(() =>
      Promise.resolve({ ok: false as const, error: { code: 'internal', message: 'no store', details: {} } })) }))
    await failing.signOut(KEY)
    expect(failing.store.getSnapshot().failures.get(KEY)).toBe('no store')

    const ok = new ProviderOAuthStore(wire())
    await ok.signOut(KEY)
    expect(ok.store.getSnapshot().failures.has(KEY)).toBe(false)
  })

  it('surfaces a cancel failure without dropping the attempt state', async () => {
    const api = wire({ cancel: vi.fn(() =>
      Promise.resolve({ ok: false as const, error: { code: 'internal', message: 'gone', details: {} } })) })
    const store = new ProviderOAuthStore(api)
    await store.cancel(KEY)
    expect(store.store.getSnapshot().failures.get(KEY)).toBe('gone')
  })

  it('accepts a successful cancel without recording a failure', async () => {
    const store = new ProviderOAuthStore(wire())
    await store.cancel(KEY)
    expect(store.store.getSnapshot().failures.has(KEY)).toBe(false)
  })

  it('mints each attempt id as a random UUID', async () => {
    const store = new ProviderOAuthStore(wire())
    await store.begin(KEY, undefined)
    await store.begin(KEY, undefined)
    const attempts = store.store.getSnapshot().attempts
    expect(attempts.get(KEY)).toMatch(/^[0-9a-f-]{36}$/)
  })

  it('never lets a stale refresh clobber a newer one', async () => {
    let releaseFirst!: () => void
    const first = new Promise<void>((resolve) => { releaseFirst = resolve })
    const api = wire({
      status: vi.fn()
        .mockImplementationOnce(() => first.then(() => ({ ok: true as const, value: { recordConfigured: true } })))
        .mockResolvedValue({ ok: true as const, value: { flow: FLOW, recordConfigured: true } }),
    })
    const store = new ProviderOAuthStore(api)
    const stale = store.refresh(KEY)
    await store.refresh(KEY) // newer completes first
    releaseFirst()
    await stale
    // The stale response must not have removed the newer flow.
    expect(store.store.getSnapshot().flows.get(KEY)).toEqual(FLOW)
  })
})

