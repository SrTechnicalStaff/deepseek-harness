/** Real composition: the plugin's route, directory, and sign-in flow register together. */

import { describe, expect, it, vi } from 'vitest'
import { Context, Service } from '@deepseek-ai/cordis'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import LlmRuntime, { createUserMessage } from '@deepseek-ai/dsh-llm'
import AttachmentStore from '@deepseek-ai/dsh-attachment'
import type {
  ImageAttachmentLimits,
  ImageAttachmentRef,
  ImageRequestPolicy,
  RequestImageAttachment,
  SaveImageAttachment,
  StoredImageAttachment,
} from '@deepseek-ai/dsh-attachment'
import { AttachmentId, ImageVariantId } from '@deepseek-ai/dsh-attachment'
import AuthorizationService from '@deepseek-ai/dsh-authorization'
import { FileSettingsProvider } from '@deepseek-ai/dsh-settings-file'
import { settingsNamespace } from '@deepseek-ai/dsh-settings'
import { apply, inject, PROVIDER } from '../src/index.ts'
import { CODEX_RECORD_KEY } from '../src/index.ts'
import { hasGrant, storeGrant } from '../src/store.ts'
import { DEVICE_TOKEN_URL, DEVICE_USER_CODE_URL, TOKEN_URL } from '../src/oauth.ts'
import { MemoryCredentials } from '../../../credentials/credentials/tests/memory.ts'

/** A host-path mapping service standing in for the filesystem provider. */
class StubFileSystem extends Service {
  constructor(ctx: Context) {
    super(ctx, 'fs')
  }

  processPathFromHostPath(hostPath: string): string | undefined {
    return hostPath === '/host/image.png' ? '/model/image.png' : undefined
  }
}

/** A minimal durable attachment backend serving one request image. */
class StaticAttachmentStore extends AttachmentStore {
  readonly imageLimits: ImageAttachmentLimits = {
    maxImageBytes: 1024 * 1024,
    maxImagesPerMessage: 4,
    maxMessageImageBytes: 4 * 1024 * 1024,
    maxImagePixels: 4_194_304,
    maxImageDimension: 2048,
    mediaTypes: ['image/png'],
  }

  validateImage(_input: SaveImageAttachment): Promise<void> {
    return Promise.resolve()
  }

  saveImage(_input: SaveImageAttachment): Promise<ImageAttachmentRef> {
    return Promise.resolve(IMAGE_REF)
  }

  readImage(ref: ImageAttachmentRef, _signal?: AbortSignal): Promise<StoredImageAttachment> {
    return Promise.resolve({ ref, data: Uint8Array.of(1, 2, 3) })
  }

  override imageHostPath(_ref: ImageAttachmentRef): string {
    return '/host/image.png'
  }

  override readImageRequest(
    ref: ImageAttachmentRef,
    _policy: ImageRequestPolicy,
    _signal?: AbortSignal,
  ): Promise<RequestImageAttachment> {
    return Promise.resolve({
      variantId: ImageVariantId(`sha256:${'b'.repeat(64)}`),
      attachment: ref,
      data: Uint8Array.of(1, 2, 3),
      mediaType: 'image/png',
      bytes: 3,
      width: ref.width,
      height: ref.height,
      depth: 'uchar',
      space: 'srgb',
      hasAlpha: true,
    })
  }
}

const IMAGE_REF: ImageAttachmentRef = {
  attachmentId: AttachmentId(`sha256:${'a'.repeat(64)}`),
  mediaType: 'image/png',
  bytes: 1024,
  width: 4,
  height: 4,
}

const accountPayload = Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: 'acct_1' } })).toString('base64url')
const BEARER = `header.${accountPayload}.sig`

async function boot(): Promise<Context> {
  const ctx = new Context()
  await ctx.plugin(LlmRuntime)
  await ctx.plugin(MemoryCredentials)
  await ctx.plugin(AuthorizationService)
  await ctx.plugin({ inject: [...inject], apply })
  return ctx
}

/** Stub the whole ChatGPT OAuth conversation for one sign-in. */
function stubDeviceLogin(): void {
  let polled = 0
  vi.stubGlobal('fetch', vi.fn((input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : 'href' in input ? input.href : input.url
    if (url === DEVICE_USER_CODE_URL) {
      return Promise.resolve(new Response(JSON.stringify({ device_auth_id: 'da', user_code: 'CODE-1', interval: '1' }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    }
    if (url === DEVICE_TOKEN_URL) {
      polled += 1
      if (polled === 1) {
        return Promise.resolve(new Response(JSON.stringify({ error: 'deviceauth_authorization_pending' }), { status: 400, headers: { 'Content-Type': 'application/json' } }))
      }
      return Promise.resolve(new Response(JSON.stringify({ authorization_code: 'code', code_verifier: 'v' }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    }
    if (url === TOKEN_URL) {
      return Promise.resolve(new Response(JSON.stringify({ access_token: 'at-1', refresh_token: 'rt-1', expires_in: 3600 }), { status: 200, headers: { 'Content-Type': 'application/json' } }))
    }
    return Promise.resolve(new Response('not found', { status: 404 }))
  }))
}

/** Stub one completed SSE response body for the wire. */
function stubCompletedStream(): void {
  const body = 'data: {"type":"response.completed","response":{"id":"r","status":"completed","usage":{"input_tokens":1,"output_tokens":1,"total_tokens":2}}}\n\n'
  vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
    ok: true,
    status: 200,
    body: new Response(body, { status: 200 }).body,
    text: () => Promise.resolve(''),
  } as unknown as Response)))
}

describe('llm-openai-codex plugin composition', () => {
  it('registers the route, its directory entry, and the sign-in flow', async () => {
    const ctx = await boot()
    const providers = ctx.llm.listProviders()
    expect(providers.map(provider => provider.id)).toContain(PROVIDER)
    expect(ctx.llm.listConfigurableProviders().map(entry => entry.provider)).toContain(PROVIDER)
    const flow = ctx.authorization.describe(CODEX_RECORD_KEY)
    expect(flow?.label).toBe('OpenAI Codex')
    expect(flow?.methods.map(method => method.id)).toEqual(['oauth'])
    expect((await ctx.llm.listModels(PROVIDER)).length).toBeGreaterThan(0)
  })

  it('runs the sign-in flow through the seam and stores the grant', async () => {
    stubDeviceLogin()
    try {
      const ctx = await boot()
      expect(await hasGrant(ctx)).toBe(false)
      const outcome = await ctx.authorization.begin({
        key: CODEX_RECORD_KEY,
        method: 'oauth',
        interaction: { notify: () => {}, prompt: () => Promise.reject(new Error('no surface')) },
      })
      expect(outcome.status).toBe('authorized')
      expect(await hasGrant(ctx)).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('streams one request through the stored grant', async () => {
    stubCompletedStream()
    try {
      const ctx = await boot()
      await storeGrant(ctx, { accessToken: BEARER, refreshToken: 'rt', expiresAt: Date.now() + 3600_000, issuedAt: Date.now() })
      const chunks: unknown[] = []
      for await (const chunk of ctx.llm.stream({
        provider: PROVIDER,
        model: 'gpt-5.4',
        messages: [],
      })) chunks.push(chunk)
      expect(chunks.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'stop' } })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('streams an image-bearing request through the mounted seams', async () => {
    let lastBody = ''
    const body = 'data: {"type":"response.completed","response":{"id":"r","status":"completed","usage":{"input_tokens":1,"output_tokens":1,"total_tokens":2}}}\n\n'
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      lastBody = typeof init?.body === 'string' ? init.body : ''
      return Promise.resolve({
        ok: true,
        status: 200,
        body: new Response(body, { status: 200 }).body,
        text: () => Promise.resolve(''),
      } as unknown as Response)
    }))
    try {
      const ctx = new Context()
      await ctx.plugin(LlmRuntime)
      await ctx.plugin(MemoryCredentials)
      await ctx.plugin(StubFileSystem)
      await ctx.plugin(StaticAttachmentStore)
      await ctx.plugin({ inject: [...inject], apply })
      await storeGrant(ctx, { accessToken: BEARER, refreshToken: 'rt', expiresAt: Date.now() + 3600_000, issuedAt: Date.now() })
      const chunks: unknown[] = []
      for await (const chunk of ctx.llm.stream({
        provider: PROVIDER,
        model: 'gpt-5.4',
        messages: [
          createUserMessage({
            source: { kind: 'user' },
            content: [{
              type: 'tool-result',
              toolCallId: 'call_9' as never,
              isError: false,
              content: [
                { type: 'text', text: 'the output' },
                { type: 'image', attachment: IMAGE_REF },
                { type: 'reasoning', text: 'quiet' },
              ],
            }],
          }),
          createUserMessage({
            source: { kind: 'user' },
            content: [
              { type: 'text', text: 'and this image' },
              { type: 'image', attachment: IMAGE_REF },
            ],
          }),
          createUserMessage({
            source: { kind: 'user' },
            content: [{
              type: 'tool-result',
              toolCallId: 'call_10' as never,
              isError: false,
              content: [{
                type: 'tool-result',
                toolCallId: 'call_11' as never,
                isError: false,
                content: [{ type: 'image', attachment: IMAGE_REF }],
              }],
            }],
          }),
        ],
      })) chunks.push(chunk)
      expect(chunks.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'stop' } })
      // The image rode the wire as input_image data URLs: inside the tool
      // result's function_call_output item and in user content with its
      // execution-world handle text.
      expect(lastBody).toContain('"type":"function_call_output"')
      expect(lastBody).toContain('"type":"input_image"')
      expect(lastBody).toContain('data:image/png;base64,')
      expect(lastBody).toContain('/model/image.png')
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('fails loud on an invalid capacity configuration', async () => {
    const ctx = new Context()
    await ctx.plugin(LlmRuntime)
    await expect(ctx.plugin({ inject: [...inject], apply }, {
      defaultContextWindow: 0,
    })).rejects.toThrow(/defaultContextWindow must be a positive integer/)
    await expect(ctx.plugin({ inject: [...inject], apply }, {
      defaultMaxTokens: -1,
    })).rejects.toThrow(/defaultMaxTokens must be a positive integer/)
  })

  it('serves settings-driven configuration swaps', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'dsh-codex-settings-'))
    try {
      const ctx = new Context()
      await ctx.plugin(LlmRuntime)
      await ctx.plugin(MemoryCredentials)
      await ctx.plugin(FileSettingsProvider, { path: join(dir, 'settings.yaml'), watch: false })
      await ctx.plugin({ inject: [...inject], apply })
      await ctx.settings.mutate(settingsNamespace('llm-openai-codex'), [{ op: 'set', path: [], value: { defaultContextWindow: 500_000 } }])
      expect(await ctx.settings.get(settingsNamespace('llm-openai-codex'))).toMatchObject({ defaultContextWindow: 500_000 })
      // The swap is exercised: a stream attempt resolves the changed
      // connection facts and fails only at the credential gate, surfaced as
      // the runtime's terminal error chunk.
      const first = await ctx.llm.stream({
        provider: PROVIDER,
        model: 'gpt-5.4',
        messages: [],
      })[Symbol.asyncIterator]().next()
      expect(first.value).toMatchObject({ type: 'finish', reason: { kind: 'error' } })
      expect(
        (first.value as { reason: { failure?: { code?: string } } }).reason.failure?.code,
      ).toBe('MISSING_CREDENTIAL')
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

