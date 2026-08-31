import { describe, expect, it } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { credentialKey } from '@deepseek-ai/dsh-credentials'
import InvariantRegistry from '@deepseek-ai/dsh-invariants'
import AuthorizationService from '@deepseek-ai/dsh-authorization'
import AuthorizationController from '../src/index.ts'
import * as ControllerInvariant from '../src/invariant.ts'
import { MemoryCredentials } from '../../../credentials/credentials/tests/memory.ts'

const KEY = credentialKey('llm-pi-ai', 'openai-codex')

describe('api-authorization-controller invariant companion', () => {
  it('reserves the package name against duplicate registration', async () => {
    const ctx = new Context()
    await ctx.plugin(InvariantRegistry)
    await ctx.plugin(ControllerInvariant)

    expect(() => {
      ctx.invariants.register('@deepseek-ai/dsh-api-authorization-controller', () => {})
    }).toThrow(/already registered/)
  })

  it('observes an empty pending table after a settled attempt settles the key', async () => {
    const ctx = new Context()
    await ctx.plugin(InvariantRegistry)
    await ctx.plugin(MemoryCredentials)
    await ctx.plugin(AuthorizationService)
    await ctx.plugin(AuthorizationController)
    ctx.authorization.registerFlow({
      key: KEY,
      label: 'OpenAI Codex',
      methods: [{ id: 'oauth', label: 'Sign in with ChatGPT' }],
      async run(session): Promise<void> {
        await session.prompt({ kind: 'text', message: 'one question' })
        await ctx.credentials.modifyRecord(KEY, () =>
          Promise.resolve({ kind: 'grant', payload: { token: 'granted' } }))
      },
    })
    await ctx.plugin(ControllerInvariant)

    const prompts: unknown[] = []
    const offPrompt = ctx.on('authorization/prompt', (event) => { prompts.push(event) })
    const settled: Promise<string> = new Promise((resolve) => {
      const off = ctx.on('authorization/settled', (key, settlement) => {
        if (key === KEY) {
          off()
          resolve(settlement)
        }
      })
    })
    ctx.authorizationController.begin(String(KEY), undefined, 'attempt-1')
    const attempt = await new Promise<{ promptId?: string }>((resolveAttempt) => {
      const poll = (): void => {
        const event = prompts[0] as { promptId?: string } | undefined
        if (event !== undefined) resolveAttempt(event)
        else setTimeout(poll, 5)
      }
      poll()
    })
    ctx.authorizationController.respond(String(KEY), attempt.promptId ?? '', 'answer')
    expect(await settled).toBe('authorized')
    offPrompt()
  })

  it('tolerates a composition with no controller while the seam settles', async () => {
    const ctx = new Context()
    await ctx.plugin(InvariantRegistry)
    await ctx.plugin(MemoryCredentials)
    await ctx.plugin(AuthorizationService)
    ctx.authorization.registerFlow({
      key: KEY,
      label: 'OpenAI Codex',
      methods: [{ id: 'oauth', label: 'Sign in with ChatGPT' }],
      async run(): Promise<void> {
        await ctx.credentials.modifyRecord(KEY, () =>
          Promise.resolve({ kind: 'grant', payload: { token: 't' } }))
      },
    })
    await ctx.plugin(ControllerInvariant)

    await ctx.authorization.begin({
      key: KEY,
      method: 'oauth',
      interaction: { notify() {}, prompt: () => Promise.resolve('') },
    })
  })
})

