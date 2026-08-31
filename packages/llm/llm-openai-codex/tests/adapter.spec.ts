/** The adapter's catalog metadata and credential gates. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import { LlmError, resolveRetryPolicy } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions } from '@deepseek-ai/dsh-llm'
import type { AttachmentStore } from '@deepseek-ai/dsh-attachment'
import { CodexAdapter, modelMetadataOf } from '../src/adapter.ts'
import type { CodexCatalogModel } from '../src/catalog.ts'

const OPTIONS = {
  defaultContextWindow: 272_000,
  defaultMaxTokens: 128_000,
  retryPolicy: resolveRetryPolicy({ mode: 'normal' }, 'llm-openai-codex: test'),
}

interface AdapterShim {
  overrides: {
    token?: string
    attachments?: boolean
    imageAccess?: boolean
  }
}

/** A store and access resolver are only option selectors in these tests. */
const STUB_STORE = {} as AttachmentStore
const STUB_ACCESS = { readonlyPath: '/tmp/image' }

function adapter(of: AdapterShim['overrides'] = {}): CodexAdapter {
  return new CodexAdapter({
    options: () => OPTIONS,
    resolveToken: () => Promise.resolve(of.token),
    ...of.attachments === undefined ? {} : { resolveAttachments: () => STUB_STORE },
    ...of.imageAccess === undefined ? {} : { resolveImageAccess: () => STUB_ACCESS },
  })
}

const accountPayload = Buffer.from(JSON.stringify({ 'https://api.openai.com/auth': { chatgpt_account_id: 'acct_1' } })).toString('base64url')
const BEARER = `header.${accountPayload}.sig`

const request: GenerateOptions = {
  provider: 'openai-codex',
  model: 'gpt-5.4',
  messages: [],
}

/** A catalog entry declaring no selectable effort, for the metadata fallback. */
const TEXT_ONLY: CodexCatalogModel = {
  id: 'text-only',
  name: 'Text Only',
  contextWindow: 1000,
  maxTokens: 100,
  input: ['text'],
  reasoningMap: {},
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('CodexAdapter metadata', () => {
  it('describes the route, lists the catalog, and resolves model facts', async () => {
    const subject = adapter()
    expect(subject.providerInfo('openai-codex')).toEqual({ id: 'openai-codex', name: 'OpenAI Codex' })
    const models = await subject.listModels('openai-codex')
    expect(models.map(model => model.id)).toContain('gpt-5.6-sol')
    expect(models.find(model => model.id === 'gpt-5.3-codex-spark')).toMatchObject({
      provider: 'openai-codex', inputModalities: ['text'],
    })
    const resolved = await subject.resolveModel('openai-codex', 'gpt-5.6-sol')
    expect(resolved.context).toEqual({ contextWindow: 272000 })
    expect(resolved.defaultMaxTokens).toBe(128000)
    expect(resolved.reasoning?.efforts.map(effort => effort.id)).toEqual(['minimal', 'xhigh', 'max'])
    expect(resolved.reasoning?.defaultEffort).toBe('max')
  })

  it('falls back to connection defaults for unknown models', async () => {
    const resolved = await adapter().resolveModel('openai-codex', 'mystery-model')
    expect(resolved.context).toEqual({ contextWindow: 272000 })
    expect(resolved.defaultMaxTokens).toBe(128000)
  })

  it('omits reasoning metadata for a catalog entry without selectable efforts', () => {
    expect(modelMetadataOf('openai-codex', TEXT_ONLY)).toEqual({
      provider: 'openai-codex',
      id: 'text-only',
      name: 'Text Only',
      inputModalities: ['text'],
      context: { contextWindow: 1000 },
      defaultMaxTokens: 100,
    })
  })
})

describe('CodexAdapter credential gates', () => {
  it('fails with MISSING_CREDENTIAL while no grant is stored', async () => {
    const chunks = adapter().stream(request)[Symbol.asyncIterator]()
    const error = await chunks.next().then(
      () => undefined,
      (caught: unknown) => caught,
    )
    expect(error).toBeInstanceOf(LlmError)
    expect((error as LlmError).code).toBe('MISSING_CREDENTIAL')
  })

  it('fails with INVALID_CREDENTIAL when the token carries no account id', async () => {
    const chunks = adapter({ token: 'no-parts' }).stream(request)[Symbol.asyncIterator]()
    const error = await chunks.next().then(
      () => undefined,
      (caught: unknown) => caught,
    )
    expect((error as LlmError).code).toBe('INVALID_CREDENTIAL')
  })
})

describe('CodexAdapter prepared and wired streams', () => {
  it('prepares a call whose stream runs the full wire', async () => {
    const body = 'data: {"type":"response.completed","response":{"id":"r","status":"completed",'
      + '"usage":{"input_tokens":1,"output_tokens":1,"total_tokens":2}}}\n\n'
    const fetchMock = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => Promise.resolve({
      ok: true,
      status: 200,
      body: new Response(body, { status: 200 }).body,
      text: () => Promise.resolve(''),
    } as Response))
    vi.stubGlobal('fetch', fetchMock)
    const subject = adapter({ token: BEARER, attachments: true, imageAccess: true })
    const prepared = await subject.prepareCall('openai-codex', 'gpt-5.4')
    expect(prepared.model.id).toBe('gpt-5.4')
    const chunks: unknown[] = []
    for await (const chunk of prepared.stream(request)) chunks.push(chunk)
    expect(chunks.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'stop' } })
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({
      Authorization: `Bearer ${BEARER}`,
      'chatgpt-account-id': 'acct_1',
    })
    vi.unstubAllGlobals()
  })

  it('resolves with no image access when the mount offers no resolver', async () => {
    const body = 'data: {"type":"response.completed","response":{"id":"r","status":"completed",'
      + '"usage":{"input_tokens":1,"output_tokens":1,"total_tokens":2}}}\n\n'
    const fetchMock = vi.fn((_input: RequestInfo | URL, _init?: RequestInit) => Promise.resolve({
      ok: true,
      status: 200,
      body: new Response(body, { status: 200 }).body,
      text: () => Promise.resolve(''),
    } as Response))
    vi.stubGlobal('fetch', fetchMock)
    const subject = adapter({ token: BEARER, attachments: true })
    const chunks: unknown[] = []
    for await (const chunk of subject.stream(request)) chunks.push(chunk)
    expect(chunks.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'stop' } })
    vi.unstubAllGlobals()
  })
})

