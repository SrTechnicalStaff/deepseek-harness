// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { credentialKey } from '@deepseek-ai/dsh-credentials'
import AuthorizationService from '@deepseek-ai/dsh-authorization'
import type {
  AuthorizationSession,
  AuthorizationSettlement,
} from '@deepseek-ai/dsh-authorization'
import { TypertRemoteFailure, remoteMethods } from '@deepseek-ai/dsh-typert-protocol'
import AuthorizationController from '../src/index.ts'
import { MemoryCredentials } from '../../../credentials/credentials/tests/memory.ts'
import { AUTHORIZATION_CONTROLLER_REMOTE_EVENTS } from '../src/remote-events.ts'
import type {
  AuthorizationNoticeEvent,
  AuthorizationPromptEvent,
} from '../src/types.ts'

const KEY = credentialKey('llm-pi-ai', 'openai-codex')
const OTHER = credentialKey('llm-pi-ai', 'anthropic')

/** A non-Error rejection value, exercising the controller's string fallback. */


describe('the controller\u2019s forwarded-event selection', () => {
  it('names exactly the two mid-attempt events it emits', () => {
    expect(AUTHORIZATION_CONTROLLER_REMOTE_EVENTS).toEqual([
      'authorization/notice',
      'authorization/prompt',
    ])
  })
})

/** A context with the credential store, the seam, and the controller. */
async function harness(registerFlow = true): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(MemoryCredentials)
  await ctx.plugin(AuthorizationService)
  if (registerFlow) {
    ctx.authorization.registerFlow({
      key: KEY,
      label: 'OpenAI Codex',
      methods: [{ id: 'oauth', label: 'Sign in with ChatGPT' }],
      async run(): Promise<void> {
        // Body supplied by the caller through the returned context.
      },
    })
  }
  await ctx.plugin(AuthorizationController)
  return ctx
}

/** A flow whose run body is decided per test. */
function registerFlow(ctx: Context, run: (session: AuthorizationSession) => Promise<void>): void {
  ctx.authorization.registerFlow({
    key: KEY,
    label: 'OpenAI Codex',
    methods: [{ id: 'oauth', label: 'Sign in with ChatGPT' }],
    async run(session) {
      await run(session)
      await ctx.credentials.modifyRecord(KEY, () =>
        Promise.resolve({ kind: 'grant', payload: { token: 'granted' } }))
    },
  })
}

/** Resolve with one next `authorization/settled` emission. */
function onceSettled(ctx: Context): Promise<AuthorizationSettlement> {
  return new Promise((resolve) => {
    const off = ctx.on('authorization/settled', (key, settlement) => {
      if (key === KEY) {
        off()
        resolve(settlement)
      }
    })
  })
}

/** Capture a synchronous or asynchronous failure as its value. */
async function failureOf(call: () => unknown): Promise<unknown> {
  try {
    await call()
  } catch (error) {
    return error
  }
  return undefined
}

describe('the authorization Remote namespace a configuration surface calls', () => {
  it('publishes the namespace from its own service key with the documented methods', async () => {
    const ctx = await harness()
    const binding = ctx.authorizationController.typertRemote
    expect(binding.serviceKey).toBe('authorizationController')
    expect(binding.namespace).toBe('authorization')
    expect(remoteMethods(ctx.authorizationController)).toEqual([
      { method: 'list', invocation: { kind: 'direct' } },
      { method: 'describe', invocation: { kind: 'direct' } },
      { method: 'status', invocation: { kind: 'direct' } },
      { method: 'begin', invocation: { kind: 'direct' } },
      { method: 'cancel', invocation: { kind: 'direct' } },
      { method: 'respond', invocation: { kind: 'direct' } },
      { method: 'signOut', invocation: { kind: 'direct' } },
    ])
  })

  it('stays registered and answers tolerantly while the seam is absent', async () => {
    const ctx = new Context()
    await ctx.plugin(AuthorizationController)
    expect(ctx.authorizationController.list()).toEqual([])
    expect(ctx.authorizationController.describe(String(KEY))).toBeUndefined()
    expect(await ctx.authorizationController.status(String(KEY)))
      .toEqual({ recordConfigured: false })
    for (const call of [
      () => ctx.authorizationController.begin(String(KEY), undefined, 'a1'),
      () => ctx.authorizationController.signOut(String(KEY)),
    ]) {
      const failure = await failureOf(call)
      expect(failure).toBeInstanceOf(TypertRemoteFailure)
      expect((failure as TypertRemoteFailure).failure).toMatchObject({ code: 'internal' })
    }
  })

  it('rejects a malformed credential key everywhere', async () => {
    const ctx = await harness()
    for (const call of [
      () => ctx.authorizationController.describe('openai-codex'),
      () => ctx.authorizationController.status('llm-pi-ai/'),
      () => ctx.authorizationController.begin('not a key', undefined, 'a1'),
      () => ctx.authorizationController.begin(String(KEY), undefined, ''),
      () =>{  ctx.authorizationController.cancel('SCOPE/ID') },
      () => ctx.authorizationController.respond('a$b/c', 'p1', 'x'),
      () => ctx.authorizationController.respond('', 'p1', 'x'),
      () => ctx.authorizationController.respond(String(KEY), '', 'x'),
      () => ctx.authorizationController.describe(''),
    ]) {
      const failure = await failureOf(call)
      expect(failure).toBeInstanceOf(TypertRemoteFailure)
      expect((failure as TypertRemoteFailure).failure).toMatchObject({ code: 'bad-request' })
    }
  })

  it('lists and describes the registered flow, and joins stored-record state', async () => {
    const ctx = await harness()
    expect(ctx.authorizationController.list()).toEqual([{
      key: KEY,
      label: 'OpenAI Codex',
      methods: [{ id: 'oauth', label: 'Sign in with ChatGPT' }],
      inFlight: false,
    }])
    expect(ctx.authorizationController.describe(String(OTHER))).toBeUndefined()
    expect(ctx.authorizationController.describe(String(KEY))).toMatchObject({
      key: KEY, label: 'OpenAI Codex', inFlight: false,
    })
    expect(await ctx.authorizationController.status(String(KEY)))
      .toEqual({
        flow: {
          key: KEY,
          label: 'OpenAI Codex',
          methods: [{ id: 'oauth', label: 'Sign in with ChatGPT' }],
          inFlight: false,
        },
        recordConfigured: false,
      })
  })

  it('refuses a begin without a flow or with an unknown method', async () => {
    const ctx = await harness()
    const noFlow = await failureOf(() => ctx.authorizationController.begin(String(OTHER), undefined, 'a1'))
    expect((noFlow as TypertRemoteFailure).failure).toMatchObject({ code: 'no-flow' })
    const badMethod = await failureOf(() => ctx.authorizationController.begin(String(KEY), 'api-key', 'a1'))
    expect((badMethod as TypertRemoteFailure).failure).toMatchObject({
      code: 'unknown-method', message: 'authorization flow for "llm-pi-ai/openai-codex" offers no method "api-key"',
    })
  })

  it('runs one attempt: notices and prompts reach the page, the answer comes back, the grant lands', async () => {
    const ctx = await harness(false)
    let prompted: Promise<string> | undefined
    registerFlow(ctx, async (session) => {
      session.notify({ message: 'Open this page to continue', url: 'https://chatgpt.com/oauth', code: 'ABC-123' })
      prompted = session.prompt({ kind: 'secret', message: 'Paste the code', placeholder: 'code' })
      const answer = await prompted
      await ctx.credentials.modifyRecord(KEY, () =>
        Promise.resolve({ kind: 'grant', payload: { token: answer } }))
    })
    const notices: AuthorizationNoticeEvent[] = []
    const prompts: AuthorizationPromptEvent[] = []
    const offNotice = ctx.on('authorization/notice', (event) => { notices.push(event) })
    const offPrompt = ctx.on('authorization/prompt', (event) => { prompts.push(event) })
    const settled = onceSettled(ctx)

    expect(ctx.authorizationController.begin(String(KEY), undefined, 'attempt-1'))
      .toEqual({ started: true })
    // Run the attempt to the point where the prompt is pending.
    await vi.waitFor(() => { expect(ctx.authorizationController.pendingCountFor(KEY)).toBe(1) })

    expect(notices).toEqual([{
      key: KEY, attemptId: 'attempt-1',
      notice: { message: 'Open this page to continue', url: 'https://chatgpt.com/oauth', code: 'ABC-123' },
    }])
    expect(prompts).toHaveLength(1)
    expect(prompts[0]).toMatchObject({
      key: KEY, attemptId: 'attempt-1',
      prompt: { kind: 'secret', message: 'Paste the code', placeholder: 'code' },
    })
    const promptId = prompts[0]?.promptId ?? ''

    expect(ctx.authorizationController.respond(String(KEY), promptId, 'verified')).toEqual({ answered: true })
    expect(await prompted).toBe('verified')
    expect(await settled).toBe('authorized')
    expect(await ctx.authorizationController.status(String(KEY)))
      .toMatchObject({ recordConfigured: true })

    offNotice()
    offPrompt()
  })

  it('answers a prompt that is already gone without error', async () => {
    const ctx = await harness()
    expect(ctx.authorizationController.respond(String(KEY), 'ghost', 'x')).toEqual({ answered: false })
  })

  it('treats a null answer as a decline and settles the attempt cancelled', async () => {
    const ctx = await harness(false)
    let declinedThrough: unknown
    registerFlow(ctx, async (session) => {
      try {
        await session.prompt({ kind: 'text', message: 'Proceed?', placeholder: 'anything' })
      } catch (error) {
        declinedThrough = error
        throw error
      }
    })
    const prompts: AuthorizationPromptEvent[] = []
    const offPrompt = ctx.on('authorization/prompt', (event) => { prompts.push(event) })
    const settled = onceSettled(ctx)

    ctx.authorizationController.begin(String(KEY), undefined, 'attempt-2')
    await vi.waitFor(() => { expect(prompts).toHaveLength(1) })
    ctx.authorizationController.respond(String(KEY), prompts[0]?.promptId ?? '', null)

    expect(await settled).toBe('cancelled')
    expect(declinedThrough).toBeInstanceOf(Error)
    offPrompt()
  })

  it('refuses a second attempt while one runs, and cancel withdraws it', async () => {
    const ctx = await harness(false)
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    registerFlow(ctx, async (session) => {
      await gate
      await session.prompt({ kind: 'text', message: 'After the gate' })
    })
    const settled = onceSettled(ctx)

    ctx.authorizationController.begin(String(KEY), undefined, 'attempt-3')
    await vi.waitFor(() => { expect(ctx.authorization.describe(KEY)?.inFlight).toBe(true) })
    const second = await failureOf(() => ctx.authorizationController.begin(String(KEY), undefined, 'attempt-3b'))
    expect((second as TypertRemoteFailure).failure).toMatchObject({ code: 'already-in-flight' })

    ctx.authorizationController.cancel(String(KEY))
    release()
    expect(await settled).toBe('cancelled')
    expect(ctx.authorizationController.pendingCountFor(KEY)).toBe(0)
  })

  it('drains a still-pending prompt when the attempt settles', async () => {
    const ctx = await harness(false)
    let prompted: Promise<string> | undefined
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    registerFlow(ctx, async (session) => {
      prompted = session.prompt({ kind: 'text', message: 'Hold on' })
      // The test asserts this rejection below; pre-attaching a handler keeps
      // the drain-time rejection from being reported as unhandled in between.
      void prompted.catch(() => {})
      await gate
    })
    const settled = onceSettled(ctx)

    ctx.authorizationController.begin(String(KEY), undefined, 'attempt-4')
    await vi.waitFor(() => { expect(ctx.authorizationController.pendingCountFor(KEY)).toBe(1) })
    ctx.authorizationController.cancel(String(KEY))
    release()
    expect(await settled).toBe('cancelled')
    await expect(prompted).rejects.toThrow(/attempt ended/)
    expect(ctx.authorizationController.pendingCountFor(KEY)).toBe(0)
  })

  it('withdraws the losing prompt when the flow aborts its own signal', async () => {
    const ctx = await harness(false)
    const racer = new AbortController()
    let prompted: Promise<string> | undefined
    let settledThrough: unknown
    registerFlow(ctx, async (session) => {
      try {
        prompted = session.prompt({ kind: 'text', message: 'Race', signal: racer.signal })
        await prompted
      } catch (error) {
        settledThrough = error
        throw error
      }
    })
    const prompts: AuthorizationPromptEvent[] = []
    const offPrompt = ctx.on('authorization/prompt', (event) => { prompts.push(event) })
    const settled = onceSettled(ctx)

    ctx.authorizationController.begin(String(KEY), undefined, 'attempt-5')
    await vi.waitFor(() => { expect(prompts).toHaveLength(1) })
    // The flow's browser callback won the race, so it withdraws the typed-code
    // prompt; that resolves the pending prompt as declined and the attempt
    // settles cancelled.
    racer.abort()
    expect(await settled).toBe('cancelled')
    expect(settledThrough).toBeInstanceOf(Error)
    await expect(prompted).rejects.toThrow(/prompt was withdrawn/)
    offPrompt()
  })

  it('ignores a signal that fires after the prompt was already answered', async () => {
    const ctx = await harness(false)
    const racer = new AbortController()
    let prompted: Promise<string> | undefined
    registerFlow(ctx, async (session) => {
      prompted = session.prompt({ kind: 'text', message: 'Won race', signal: racer.signal })
      const answer = await prompted
      // The losing half of the race withdraws its signal only after the
      // winner already submitted; the already-taken prompt must not be
      // unsettled, so the answer lands untouched.
      racer.abort()
      void answer
    })
    const prompts: AuthorizationPromptEvent[] = []
    const offPrompt = ctx.on('authorization/prompt', (event) => { prompts.push(event) })
    const settled = onceSettled(ctx)

    ctx.authorizationController.begin(String(KEY), undefined, 'attempt-6b')
    await vi.waitFor(() => { expect(prompts).toHaveLength(1) })
    ctx.authorizationController.respond(String(KEY), prompts[0]?.promptId ?? '', 'winner')
    expect(await settled).toBe('authorized')
    offPrompt()
  })

  it('signs out by deleting the stored record', async () => {
    const ctx = await harness()
    await ctx.credentials.modifyRecord(KEY, () =>
      Promise.resolve({ kind: 'grant', payload: { token: 't' } }))
    expect((await ctx.authorizationController.status(String(KEY))).recordConfigured).toBe(true)
    await ctx.authorizationController.signOut(String(KEY))
    expect((await ctx.authorizationController.status(String(KEY))).recordConfigured).toBe(false)
  })

  it('emits authorization/settled through the seam fan-out that stays registered', async () => {
    const ctx = await harness(false)
    const settled = onceSettled(ctx)
    registerFlow(ctx, async () => {})
    ctx.authorizationController.begin(String(KEY), undefined, 'attempt-6')
    expect(await settled).toBe('authorized')
    expect((await ctx.authorizationController.status(String(KEY))).recordConfigured).toBe(true)
  })

  it('answers every prompt kind: select options, secrets without placeholder, and plain text', async () => {
    const ctx = await harness(false)
    const answers: string[] = []
    registerFlow(ctx, async (session) => {
      answers.push(await session.prompt({
        kind: 'select', message: 'Pick one', options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
      }))
      answers.push(await session.prompt({ kind: 'secret', message: 'A secret with no placeholder' }))
      answers.push(await session.prompt({ kind: 'text', message: 'Plain text' }))
    })
    const prompts: AuthorizationPromptEvent[] = []
    const offPrompt = ctx.on('authorization/prompt', (event) => { prompts.push(event) })
    const settled = onceSettled(ctx)

    ctx.authorizationController.begin(String(KEY), undefined, 'attempt-8')
    // The flow asks one question at a time and only after the previous answer,
    // so answer each as it lands.
    await vi.waitFor(() => { expect(prompts).toHaveLength(1) })
    expect(prompts[0]?.prompt).toMatchObject({
      kind: 'select', message: 'Pick one',
      options: [{ id: 'a', label: 'A' }, { id: 'b', label: 'B' }],
    })
    ctx.authorizationController.respond(String(KEY), prompts[0]?.promptId ?? '', 'b')
    await vi.waitFor(() => { expect(prompts).toHaveLength(2) })
    expect(prompts[1]?.prompt).toMatchObject({
      kind: 'secret', message: 'A secret with no placeholder',
    })
    ctx.authorizationController.respond(String(KEY), prompts[1]?.promptId ?? '', 's3cr3t')
    await vi.waitFor(() => { expect(prompts).toHaveLength(3) })
    expect(prompts[2]?.prompt).toMatchObject({ kind: 'text', message: 'Plain text' })
    ctx.authorizationController.respond(String(KEY), prompts[2]?.promptId ?? '', 'plain')

    expect(await settled).toBe('authorized')
    expect(answers).toEqual(['b', 's3cr3t', 'plain'])
    expect(ctx.authorizationController.pendingCountFor(KEY)).toBe(0)
    offPrompt()
  })

  it('signs out and reports a refused delete as internal', async () => {
    class ThrowingDeleteCredentials extends MemoryCredentials {
      override deleteRecord(): Promise<void> {
        return Promise.reject(new Error('the store refuses'))
      }
    }
    class LiteralRejectingDeleteCredentials extends MemoryCredentials {
      override async deleteRecord(): Promise<void> {
        // A foreign (non-Error) rejection keeps the string fallback reachable.
        throw 'the store refuses without an Error'
      }
    }
    for (const ProviderClass of [ThrowingDeleteCredentials, LiteralRejectingDeleteCredentials]) {
      const ctx = new Context()
      await ctx.plugin(ProviderClass)
      await ctx.plugin(AuthorizationService)
      await ctx.plugin(AuthorizationController)
      await ctx.credentials.modifyRecord(KEY, () =>
        Promise.resolve({ kind: 'grant', payload: { token: 't' } }))
      const failure = await failureOf(() => ctx.authorizationController.signOut(String(KEY)))
      expect((failure as TypertRemoteFailure).failure).toMatchObject({ code: 'internal' })
    }
  })

  it('logs a failed attempt without losing the settled event', async () => {
    const ctx = await harness(false)
    const warn = vi.spyOn(ctx.logger, 'warn').mockImplementation(() => {})
    registerFlow(ctx, async () => {
      throw new Error('the provider exploded')
    })
    const settled = onceSettled(ctx)
    ctx.authorizationController.begin(String(KEY), undefined, 'attempt-7')
    expect(await settled).toBe('failed')
    await vi.waitFor(() => { expect(warn).toHaveBeenCalled() })
    expect(ctx.authorizationController.pendingCountFor(KEY)).toBe(0)
  })
})






