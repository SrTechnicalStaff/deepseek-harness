// @vitest-environment jsdom
/** The provider-card sign-in control over a scripted store. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { bindSnapshotSelector } from '@deepseek-ai/dsh-client-test-runtime'
import { ProviderCardOAuth } from '../src/client/ProviderCardOAuth.tsx'
import type { ProviderCardOAuthInjected, ProviderCardOAuthProps } from '../src/client/ProviderCardOAuth.tsx'
import { ProviderOAuthStore } from '../src/client/store.ts'
import type { ProviderOAuthWire } from '../src/client/store.ts'
import type { CredentialKey } from '@deepseek-ai/dsh-credentials/types'
import { en } from '../src/client/locales.ts'

afterEach(cleanup)

const KEY = 'llm-pi-ai/openai-codex' as CredentialKey

const t: ProviderCardOAuthInjected['t'] = key => en[key]

const FLOW = {
  key: KEY,
  label: 'OpenAI Codex',
  methods: [{ id: 'oauth', label: 'Sign in with ChatGPT' }],
  inFlight: false,
}

const ROW = {
  provider: 'openai-codex',
  displayName: 'openai-codex',
  settingsNs: 'llm-pi-ai',
  settingsPath: ['providers', 'openai-codex'],
  active: false,
}

/** A stub authorization wire; every method an observable mock. */
function wire(overrides: Partial<ProviderOAuthWire> = {}): ProviderOAuthWire {
  return {
    list: vi.fn(() => Promise.resolve({ ok: true as const, value: [] })),
    status: vi.fn(() => Promise.resolve({ ok: true as const, value: { flow: FLOW, recordConfigured: false } })),
    begin: vi.fn(() => Promise.resolve({ ok: true as const, value: { started: true as const } })),
    cancel: vi.fn(() => Promise.resolve({ ok: true as const, value: undefined })),
    respond: vi.fn(() => Promise.resolve({ ok: true as const, value: { answered: true } })),
    signOut: vi.fn(() => Promise.resolve({ ok: true as const, value: undefined })),
    ...overrides,
  }
}

/** Render the card over one store after its flow has loaded. */
async function renderCard(store: ProviderOAuthStore): Promise<ReturnType<typeof render>> {
  await act(async () => { await store.refresh(KEY) })
  const props: ProviderCardOAuthProps = {
    provider: ROW,
    configured: false,
    keyConfigured: false,
    controller: store,
    useOauth: bindSnapshotSelector(store.store),
    t,
  } as never
  let result!: ReturnType<typeof render>
  await act(async () => {
    result = render(<ProviderCardOAuth {...props} />)
    await Promise.resolve()
  })
  return result
}

/** Assemble the composed props for one card render (standard props are shell-bound). */
function cardProps(options: { store?: ProviderOAuthStore; t?: ProviderCardOAuthInjected['t'] }): ProviderCardOAuthProps {
  const { store: controller, t: copy } = options
  return {
    provider: ROW,
    configured: false,
    keyConfigured: false,
    ...(controller === undefined ? {} : { controller }),
    ...(controller === undefined ? {} : { useOauth: bindSnapshotSelector(controller.store) }),
    ...(copy === undefined ? {} : { t: copy }),
  } as ProviderCardOAuthProps
}

describe('ProviderCardOAuth', () => {
  it('renders nothing while no flow registers the route', async () => {
    const store = new ProviderOAuthStore(wire({
      status: vi.fn(() => Promise.resolve({ ok: true as const, value: { recordConfigured: false } })),
    }))
    await act(async () => { await store.refresh(KEY) })
    const { container } = render(<ProviderCardOAuth {...cardProps({ store, t })} />,
    )
    await act(async () => { await Promise.resolve() })
    expect(container.innerHTML).toBe('')
  })

  it('offers sign in for a dormant OAuth-only route and starts the attempt', async () => {
    const api = wire()
    const begin = vi.mocked(api.begin)
    const store = new ProviderOAuthStore(api)
    await renderCard(store)
    const button = screen.getByRole('button', { name: t('signIn') })
    await act(async () => { fireEvent.click(button) })
    await waitFor(() => {
      expect(begin).toHaveBeenCalledWith(KEY, 'oauth', expect.any(String))
    })
  })

  it('waiting for an absent flow renders no control until the snapshot settles it', async () => {
    const store = new ProviderOAuthStore(wire({
      status: vi.fn(() => Promise.resolve({ ok: true as const, value: { recordConfigured: false } })),
    }))
    const { container } = render(<ProviderCardOAuth {...cardProps({ store, t })} />)
    expect(container.innerHTML).toBe('')
  })

  it('renders nothing while store wiring is absent', async () => {
    const { container } = render(<ProviderCardOAuth {...cardProps({ t })} />)
    expect(container.innerHTML).toBe('')
  })

  it('renders nothing while copy is absent', async () => {
    const store = new ProviderOAuthStore(wire())
    await act(async () => { await store.refresh(KEY) })
    const { container } = render(<ProviderCardOAuth {...cardProps({ store })} />)
    expect(container.innerHTML).toBe('')
  })

  it('offers a method selector when the flow offers more than one login path', async () => {
    const api = wire()
    const begin = vi.mocked(api.begin)
    vi.mocked(api.status).mockResolvedValue({
      ok: true,
      value: {
        flow: {
          ...FLOW,
          methods: [{ id: 'oauth', label: 'Sign in with ChatGPT' }, { id: 'api-key', label: 'Paste a key' }],
        },
        recordConfigured: false,
      },
    })
    const store = new ProviderOAuthStore(api)
    await renderCard(store)
    const select = screen.getByLabelText(t('chooseMethod'))
    fireEvent.change(select, { target: { value: 'api-key' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: t('signIn') })) })
    await waitFor(() => {
      expect(begin).toHaveBeenCalledWith(KEY, 'api-key', expect.any(String))
    })
  })

  it('shows the in-flight panel with notices and the current prompt, and submits the answer', async () => {
    const api = wire()
    const respond = vi.mocked(api.respond)
    const store = new ProviderOAuthStore(api)
    await act(async () => { await store.begin(KEY, undefined) })
    const attemptId = store.store.getSnapshot().attempts.get(KEY) ?? ''
    await act(async () => {
      store.notice({
        key: KEY, attemptId,
        notice: { message: 'Open this page to continue', url: 'https://chatgpt.com/oauth', code: 'ABC-123' },
      })
      store.prompt({
        key: KEY, attemptId, promptId: 'p1',
        prompt: { kind: 'secret', message: 'Paste the code', placeholder: 'code' },
      })
    })
    await renderCard(store)
    expect(screen.getByText('Open this page to continue')).toBeDefined()
    expect(screen.getByRole('link', { name: t('openPage') }).getAttribute('href'))
      .toBe('https://chatgpt.com/oauth')
    expect(screen.getByText('ABC-123')).toBeDefined()
    const input = screen.getByPlaceholderText('code')
    fireEvent.change(input, { target: { value: 'verified' } })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: t('send') })) })
    await waitFor(() => {
      expect(respond).toHaveBeenCalledWith(KEY, 'p1', 'verified')
    })
  })

  it('answers a select prompt with the chosen option and declines a text prompt', async () => {
    const api = wire()
    const respond = vi.mocked(api.respond)
    const store = new ProviderOAuthStore(api)
    await act(async () => { await store.begin(KEY, undefined) })
    const attemptId = store.store.getSnapshot().attempts.get(KEY) ?? ''
    await act(async () => {
      store.prompt({
        key: KEY, attemptId, promptId: 'p2',
        prompt: {
          kind: 'select', message: 'Pick an account',
          options: [{ id: 'a', label: 'Account A' }],
        },
      })
    })
    await renderCard(store)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Account A' })) })
    await waitFor(() => {
      expect(respond).toHaveBeenCalledWith(KEY, 'p2', 'a')
    })
    // The select form still guards against an answering submit.
    fireEvent.submit(document.querySelector('form') as HTMLFormElement)
    await waitFor(() => {
      expect(respond).not.toHaveBeenCalledWith(KEY, 'p2', null)
    })
    await act(async () => {
      store.prompt({
        key: KEY, attemptId, promptId: 'p3',
        prompt: { kind: 'text', message: 'Type it' },
      })
    })
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: t('dismiss') })) })
    await waitFor(() => {
      expect(respond).toHaveBeenCalledWith(KEY, 'p3', null)
    })
  })

  it('cancels a running attempt from the panel', async () => {
    const api = wire()
    const cancel = vi.mocked(api.cancel)
    const store = new ProviderOAuthStore(api)
    await act(async () => { await store.begin(KEY, undefined) })
    await renderCard(store)
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: t('cancel') })) })
    await waitFor(() => {
      expect(cancel).toHaveBeenCalledWith(KEY)
    })
  })

  it('renders a plain-text notice without a link or code', async () => {
    const store = new ProviderOAuthStore(wire())
    await act(async () => { await store.begin(KEY, undefined) })
    const attemptId = store.store.getSnapshot().attempts.get(KEY) ?? ''
    await act(async () => {
      store.notice({ key: KEY, attemptId, notice: { message: 'Waiting for the browser' } })
    })
    await renderCard(store)
    expect(screen.getByText('Waiting for the browser')).toBeDefined()
  })

  it('shows a failure line while an attempt fails', async () => {
    const api = wire({
      respond: vi.fn(() =>
        Promise.resolve({ ok: false as const, error: { code: 'internal', message: 'the provider said no', details: {} } })),
    })
    const store = new ProviderOAuthStore(api)
    // Seed the flow, mount the card, and let the card's own mount refresh
    // settle before the attempt starts, so its success cannot clear the
    // failure the failing answer records.
    await act(async () => { await store.refresh(KEY) })
    render(<ProviderCardOAuth {...cardProps({ store, t })} />)
    await act(async () => { await new Promise<void>(resolve => setTimeout(resolve, 0)) })
    await act(async () => { await store.begin(KEY, undefined) })
    await act(async () => { await store.answer(KEY, 'p', 'typed') })
    expect(screen.getByText(`${t('attemptFailed')} the provider said no`)).toBeDefined()
  })

  it('shows signed-in state and signs out', async () => {
    const api = wire()
    const signOut = vi.mocked(api.signOut)
    vi.mocked(api.status).mockResolvedValue({
      ok: true,
      value: { flow: FLOW, recordConfigured: true },
    })
    const store = new ProviderOAuthStore(api)
    await renderCard(store)
    expect(screen.getByText(t('signedIn'))).toBeDefined()
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: t('signOut') })) })
    await waitFor(() => {
      expect(signOut).toHaveBeenCalledWith(KEY)
    })
  })
})

