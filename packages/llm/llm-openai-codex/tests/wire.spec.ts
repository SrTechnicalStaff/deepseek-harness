/** The codex wire translation over fixture SSE bodies. */

import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'
import type { Branded } from '@deepseek-ai/dsh-brand'
import type { AttachmentId } from '@deepseek-ai/dsh-attachment'
import { createUserMessage, createToolResultMessage } from '@deepseek-ai/dsh-llm'
import { ReasoningEffortId, ToolCallId } from '@deepseek-ai/dsh-llm'
import { applyImageBounds, codexResponsesUrl, streamCodex } from '../src/wire.ts'

const CONNECTION = {
  accessToken: 'at',
  accountId: 'acct_1',
}

/** One event in SSE framing. */
function sseEvent(payload: object): string {
  return `data: ${JSON.stringify(payload)}\n\n`
}

/** Collect a full stream over one SSE fixture body. */
async function collect(events: string): Promise<StreamChunk[]> {
  const source = new Response(events, { status: 200 }).body as ReadableStream<Uint8Array>
  const chunks: StreamChunk[] = []
  // The wire reads `response.body` through its own fetch; to drive fixtures
  // without a network, the fetch stub returns a Response wrapping the body.
  const fetchMock = vi.fn(() => Promise.resolve({
    ok: true,
    status: 200,
    body: source,
    text: () => Promise.resolve(''),
  } as Response))
  vi.stubGlobal('fetch', fetchMock)
  const request = minimalOptions()
  for await (const chunk of streamCodex(request, CONNECTION, undefined, undefined)) chunks.push(chunk)
  return chunks
}

function minimalOptions(): GenerateOptions {
  return {
    provider: 'openai-codex',
    model: 'gpt-5.4',
    messages: [createUserMessage({ source: { kind: 'user' }, content: [{ type: 'text', text: 'hi' }] })],
  }
}

afterEach(() => {
  vi.unstubAllGlobals()
})

const usage = {
  input_tokens: 100,
  output_tokens: 50,
  total_tokens: 150,
  input_tokens_details: { cached_tokens: 10, cache_write_tokens: 5 },
  output_tokens_details: { reasoning_tokens: 7 },
}

const completed = sseEvent({ type: 'response.completed', response: { id: 'resp_1', status: 'completed', usage } })

describe('codexResponsesUrl', () => {
  it('derives the responses path from any base form', () => {
    expect(codexResponsesUrl(undefined)).toBe('https://chatgpt.com/backend-api/codex/responses')
    expect(codexResponsesUrl('https://chatgpt.com/backend-api/')).toBe('https://chatgpt.com/backend-api/codex/responses')
    expect(codexResponsesUrl('https://x.example/codex')).toBe('https://x.example/codex/responses')
    expect(codexResponsesUrl('https://x.example/codex/responses')).toBe('https://x.example/codex/responses')
  })
})

describe('streamCodex', () => {
  it('translates a plain text response into chunks', async () => {
    const chunks = await collect(
      sseEvent({ type: 'response.created', response: { id: 'resp_1' } })
      + sseEvent({ type: 'response.output_item.added', output_index: 0, item: { type: 'message', id: 'm1' } })
      + sseEvent({ type: 'response.output_text.delta', output_index: 0, delta: 'Hello' })
      + sseEvent({ type: 'response.output_text.delta', output_index: 0, delta: ' world' })
      + sseEvent({ type: 'response.output_item.done', output_index: 0, item: {
        type: 'message', id: 'm1', phase: 'final_answer',
        content: [{ type: 'output_text', text: 'Hello world' }, 'stray-entry'],
      } })
      + completed,
    )
    expect(chunks).toEqual([
      { type: 'block-start', index: 0, blockType: 'text' },
      { type: 'text-delta', index: 0, text: 'Hello' },
      { type: 'text-delta', index: 0, text: ' world' },
      { type: 'block-end', index: 0, block: { type: 'text', text: 'Hello world' } },
      {
        type: 'usage',
        usage: {
          inputTokens: 85, // 100 - 10 cached - 5 cache-write
          outputTokens: 50,
          totalTokens: 150,
          cacheReadTokens: 10,
          cacheWriteTokens: 5,
          reasoningTokens: 7,
        },
      },
      { type: 'finish', reason: { kind: 'stop' }, replayState: { response: { responseId: 'resp_1' } } },
    ])
  })

  it('translates tool calls and switches the finish reason to tool-calls', async () => {
    const chunks = await collect(
      sseEvent({ type: 'response.output_item.added', output_index: 0, item: { type: 'function_call', call_id: 'call_1', name: 'read' } })
      + sseEvent({ type: 'response.function_call_arguments.delta', output_index: 0, delta: '{"file"' })
      + sseEvent({ type: 'response.function_call_arguments.done', output_index: 0, arguments: '{"file":"a.txt"}' })
      + sseEvent({ type: 'response.output_item.done', output_index: 0, item: {
        type: 'function_call', call_id: 'call_1', name: 'read', arguments: { file: 'a.txt' },
      } })
      + completed,
    )
    expect(chunks[0]).toEqual({ type: 'block-start', index: 0, blockType: 'tool-call' })
    expect(chunks[1]).toMatchObject({
      type: 'tool-call-delta', index: 0, id: ToolCallId('call_1'), argumentsDelta: '{"file"',
    })
    expect(chunks[2]).toEqual({
      type: 'tool-call-delta', index: 0, id: ToolCallId('call_1'), name: 'read', argumentsDelta: ':"a.txt"}',
    })
    expect(chunks[3]).toEqual({
      type: 'block-end',
      index: 0,
      block: { type: 'tool-call', id: ToolCallId('call_1'), name: 'read', arguments: '{"file":"a.txt"}' },
    })
    expect(chunks.at(-1)).toEqual({ type: 'finish', reason: { kind: 'tool-calls' }, replayState: { response: { responseId: 'resp_1' } } })
  })

  it('translates reasoning blocks', async () => {
    const chunks = await collect(
      sseEvent({ type: 'response.output_item.added', output_index: 0, item: { type: 'reasoning', id: 'r1' } })
      + sseEvent({ type: 'response.reasoning_summary_text.delta', output_index: 0, delta: 'sum' })
      + sseEvent({ type: 'response.reasoning_text.delta', output_index: 0 })
      + sseEvent({ type: 'response.reasoning_text.delta', output_index: 0, delta: 'think' })
      + sseEvent({ type: 'response.reasoning_summary_part.done', output_index: 0 })
      + sseEvent({ type: 'response.output_item.done', output_index: 0, item: {
        type: 'reasoning', id: 'r1', content: [{ nope: 1 }],
      } })
      + completed,
    )
    expect(chunks[0]).toEqual({ type: 'block-start', index: 0, blockType: 'reasoning' })
    expect(chunks[1]).toEqual({ type: 'reasoning-delta', index: 0, text: 'sum' })
    // A delta event without a delta field emits an empty delta.
    expect(chunks[2]).toEqual({ type: 'reasoning-delta', index: 0, text: '' })
    expect(chunks[3]).toEqual({ type: 'reasoning-delta', index: 0, text: 'think' })
    expect(chunks[4]).toEqual({ type: 'reasoning-delta', index: 0, text: '\n\n' })
    // A done whose content carries no summary text falls back to the slot's
    // accumulated deltas; a second reasoning item with real summary content
    // takes the content path.
    expect(chunks[5]).toEqual({ type: 'block-end', index: 0, block: { type: 'reasoning', text: 'sumthink' } })
    const chunksWithSummary = await collect(
      sseEvent({ type: 'response.output_item.added', output_index: 0, item: { type: 'reasoning', id: 'r2' } })
      + sseEvent({ type: 'response.output_text.delta', output_index: 1, delta: 'noise' })
      + sseEvent({ type: 'response.output_item.done', output_index: 0, item: {
        type: 'reasoning', id: 'r2', content: [{ type: 'summary_text', text: 'S' }],
      } })
      + completed,
    )
    expect(chunksWithSummary[0]).toEqual({ type: 'block-start', index: 0, blockType: 'reasoning' })
    expect(chunksWithSummary[1]).toEqual({
      type: 'block-end', index: 0, block: { type: 'reasoning', text: 'S' },
    })
    // A reasoning item whose done carries no content and no accumulated text
    // ends as an empty reasoning block.
    const emptySlot = await collect(
      sseEvent({ type: 'response.output_item.added', output_index: 0, item: { type: 'reasoning', id: 'r3' } })
      + sseEvent({ type: 'response.output_item.done', output_index: 0, item: { type: 'reasoning', id: 'r3', content: [{}] } })
      + completed,
    )
    expect(emptySlot[1]).toEqual({ type: 'block-end', index: 0, block: { type: 'reasoning', text: '' } })
  })

  it('handles custom tool calls and partial added events', async () => {
    const chunks = await collect(
      sseEvent({ type: 'response.created' })
      + sseEvent({ type: 'response.created', response: { nope: 1 } })
      + sseEvent({ type: 'response.output_item.added', output_index: 0 })
      + sseEvent({ type: 'response.output_item.added', output_index: 1, item: { type: 'custom_tool_call' } })
      + sseEvent({ type: 'response.function_call_arguments.delta', output_index: 1 })
      + sseEvent({ type: 'response.function_call_arguments.delta', output_index: 1, delta: '{"a":' })
      + sseEvent({ type: 'response.function_call_arguments.done', output_index: 1, arguments: '{"a":1}' })
      + sseEvent({ type: 'response.function_call_arguments.done', output_index: 1, arguments: 'XYZ' })
      + sseEvent({ type: 'response.function_call_arguments.done', output_index: 1 })
      + sseEvent({ type: 'response.output_item.done', output_index: 1, item: {
        type: 'custom_tool_call', call_id: 'c9', name: 'search', arguments: { a: 1 },
      } })
      + sseEvent({ type: 'response.output_item.added', output_index: 2, item: { type: 'message', id: 'm9' } })
      + sseEvent({ type: 'response.output_text.delta', output_index: 2 })
      + sseEvent({ type: 'response.output_item.done', output_index: 2, item: {
        type: 'message', id: 'm9', content: 'not-an-array',
      } })
      + sseEvent({ type: 'response.function_call_arguments.delta', output_index: 2, delta: 'x' })
      + sseEvent({ type: 'response.function_call_arguments.done', output_index: 2 })
      + sseEvent({ type: 'response.output_item.done', output_index: 3 })
      + sseEvent({ type: 'response.output_item.added', output_index: 3, item: { type: 'message', id: 'm10' } })
      + sseEvent({ type: 'response.output_item.done', output_index: 3, item: {
        type: 'message', id: 'm10', content: [{ type: 'refusal', refusal: 'R' }, { type: 'output_text' }],
      } })
      + sseEvent({ type: 'response.output_item.added', output_index: 4, item: { type: 'function_call', call_id: 'c2', name: 'last' } })
      + sseEvent({ type: 'response.function_call_arguments.done', output_index: 4, arguments: '{"z":' })
      + sseEvent({ type: 'response.output_item.done', output_index: 4, item: {
        type: 'function_call',
      } })
      + completed,
    )
    // The item-less added occupies no block; the custom call is content 0,
    // and the message whose content is not an array ends as an empty text.
    expect(chunks[0]).toEqual({ type: 'block-start', index: 0, blockType: 'tool-call' })
    // A delta event without a delta field emits an empty delta.
    expect(chunks[1]).toEqual({ type: 'tool-call-delta', index: 0, id: ToolCallId(''), argumentsDelta: '' })
    expect(chunks[2]).toMatchObject({ type: 'tool-call-delta', index: 0, argumentsDelta: '{"a":' })
    // The slot opened without a call id; the done event carries it, so the
    // delta id is empty and the block-end below is authoritative. A second
    // done whose arguments do not continue the accumulation emits them whole;
    // a third one without an arguments field emits nothing.
    expect(chunks[3]).toEqual({
      type: 'tool-call-delta', index: 0, id: ToolCallId(''), argumentsDelta: '1}',
    })
    expect(chunks[4]).toEqual({
      type: 'tool-call-delta', index: 0, id: ToolCallId(''), argumentsDelta: 'XYZ',
    })
    expect(chunks[5]).toEqual({
      type: 'block-end',
      index: 0,
      block: { type: 'tool-call', id: ToolCallId('c9'), name: 'search', arguments: '{"a":1}' },
    })
    expect(chunks[6]).toEqual({ type: 'block-start', index: 1, blockType: 'text' })
    expect(chunks[7]).toEqual({ type: 'text-delta', index: 1, text: '' })
    expect(chunks[8]).toEqual({ type: 'block-end', index: 1, block: { type: 'text', text: '' } })
    // The trailing arguments deltas find no slot and are dropped; a done
    // without an item is skipped.
    expect(chunks[9]).toEqual({ type: 'block-start', index: 2, blockType: 'text' })
    expect(chunks[10]).toEqual({ type: 'block-end', index: 2, block: { type: 'text', text: 'R' } })
    expect(chunks[11]).toEqual({ type: 'block-start', index: 3, blockType: 'tool-call' })
    // A done whose slot never saw a delta starts from an empty accumulator.
    expect(chunks[12]).toEqual({
      type: 'tool-call-delta', index: 3, id: ToolCallId('c2'), name: 'last', argumentsDelta: '{"z":',
    })
    // A done without an arguments field serializes the empty object.
    expect(chunks[13]).toEqual({
      type: 'block-end',
      index: 3,
      block: { type: 'tool-call', id: ToolCallId('c2'), name: 'last', arguments: '{}' },
    })
    expect(chunks[14]).toMatchObject({ type: 'usage', usage: { inputTokens: 85, outputTokens: 50, totalTokens: 150 } })
    // The completed fixture still carries the session's response id, so the
    // finish keeps its replay state.
    expect(chunks.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'tool-calls' } })
  })

  it('maps max-token truncation and failed responses', async () => {
    const truncated = await collect(
      sseEvent({ type: 'response.output_item.added', output_index: 0, item: { type: 'message', id: 'm' } })
      + sseEvent({ type: 'response.output_text.delta', output_index: 0, delta: 'x' })
      + sseEvent({ type: 'response.incomplete', response: { id: 'r', status: 'incomplete', incomplete_details: { reason: 'max_output_tokens' } } }),
    )
    expect(truncated.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'max-tokens' } })

    await expect(collect(
      sseEvent({ type: 'response.failed', response: { id: 'r', status: 'failed', error: { code: 'overloaded', message: 'busy' } } }),
    )).rejects.toThrow(/overloaded: busy/)
    // Failures with no response or no error payload name the absence.
    await expect(collect(sseEvent({ type: 'response.failed' })))
      .rejects.toThrow(/no error details/)
    await expect(collect(sseEvent({ type: 'response.failed', response: { id: 'r' } })))
      .rejects.toThrow(/no error details/)
    await expect(collect(sseEvent({ type: 'response.failed', response: { error: {} } })))
      .rejects.toThrow(/unknown: no message/)
    await expect(collect(sseEvent({ type: 'error' })))
      .rejects.toThrow(/ChatGPT stream error: /)
  })

  it('maps opaque truncations, queued terminals, and the error event', async () => {
    const opaque = await collect(
      sseEvent({ type: 'response.output_item.added', output_index: 0, item: { type: 'message', id: 'm' } })
      + sseEvent({ type: 'response.incomplete', response: { id: 'r', status: 'incomplete' } }),
    )
    expect(opaque.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'error' } })
    const interrupted = await collect(
      sseEvent({ type: 'response.output_item.added', output_index: 0, item: { type: 'message', id: 'm' } })
      + sseEvent({ type: 'response.incomplete', response: { id: 'r', status: 'incomplete', incomplete_details: { reason: 'interrupted' } } }),
    )
    expect(interrupted.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'error' } })
    // A terminal status `failed` maps to the error finish like the failed event.
    const failedStatus = await collect(
      sseEvent({ type: 'response.completed', response: { id: 'r', status: 'failed' } }),
    )
    expect(failedStatus.at(-1)).toMatchObject({
      type: 'finish',
      reason: { kind: 'error', failure: { message: 'ChatGPT response ended with status failed' } },
    })
    // A usage payload without input or total fields counts the present ones.
    const minUsage = await collect(
      sseEvent({ type: 'response.completed', response: { id: 'r', status: 'completed', usage: { output_tokens: 5 } } }),
    )
    expect(minUsage[0]).toEqual({ type: 'usage', usage: { inputTokens: 0, outputTokens: 5 } })
    // An empty usage payload counts zero for every field.
    const emptyUsage = await collect(
      sseEvent({ type: 'response.completed', response: { id: 'r', status: 'completed', usage: {} } }),
    )
    expect(emptyUsage[0]).toEqual({ type: 'usage', usage: { inputTokens: 0, outputTokens: 0 } })
    const queued = await collect(
      sseEvent({ type: 'response.completed', response: { id: 'r', status: 'queued' } }),
    )
    expect(queued.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'stop' } })
    await expect(collect(sseEvent({ type: 'error', code: 'gone', message: 'transport blew up' })))
      .rejects.toThrow(/transport blew up/)
    // A terminal without usage payload yields the zero usage accounting.
    const bare = await collect(sseEvent({ type: 'response.done', response: { id: 'r', status: 'completed' } }))
    expect(bare[0]).toEqual({ type: 'usage', usage: { inputTokens: 0, outputTokens: 0 } })
    // A terminal without a response payload reads its status from the event.
    const eventStatus = await collect(sseEvent({ type: 'response.completed', status: 'completed' }))
    expect(eventStatus.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'stop' } })
  })

  it('skips alien item kinds and non-JSON SSE payloads', async () => {
    const chunks = await collect(
      sseEvent({ type: 'response.output_item.added', output_index: 0, item: { type: 'tool_search_call', id: 's1' } })
      + sseEvent({ type: 'response.reasoning_text.delta', output_index: 0, delta: 'orphaned' })
      + sseEvent({ type: 'response.output_text.delta', output_index: 0, delta: 'orphaned' })
      + sseEvent({ type: 'response.reasoning_summary_part.done', output_index: 0 })
      + sseEvent({ type: 'response.output_item.done', output_index: 0, item: { type: 'message', content: [] } })
      + 'data: not-json\n\n'
      + 'data: {"nope":1}\n\n'
      + 'data: [DONE]\n\n'
      + sseEvent({ type: 'response.completed', response: { id: 'r', status: 'completed' } }),
    )
    // The alien item and its orphaned reasoning deltas occupy no harness
    // block; only the terminal remains.
    expect(chunks.map(chunk => chunk.type)).toEqual(['usage', 'finish'])
  })

  it('stops consuming an aborted stream', async () => {
    const controller = new AbortController()
    const trailing = 'data: {"type":"response.output_item.added","output_index":0,"item":{"type":"message","id":"m"}}\n\n'
      + 'data: not-json\n\n'
    vi.stubGlobal('fetch', vi.fn(() => Promise.resolve({
      ok: true,
      status: 200,
      body: new Response(trailing, { status: 200 }).body,
      text: () => Promise.resolve(''),
    } as Response)))
    const generator = streamCodex(
      { ...minimalOptions(), signal: controller.signal },
      CONNECTION,
      undefined,
      undefined,
    )
    const first = await generator.next()
    expect(first.done).toBe(false)
    controller.abort()
    // The next pull skips the non-JSON tail at the abort check and ends the
    // stream without a terminal.
    await expect(generator.next()).rejects.toThrow(/before a terminal response event/)
    vi.unstubAllGlobals()

    // An already-aborted stream still delivers a terminal that already
    // arrived; consumption stops after it.
    const fetchMock = vi.fn(() => Promise.resolve({
      ok: true,
      status: 200,
      body: new Response(completed, { status: 200 }).body,
      text: () => Promise.resolve(''),
    } as Response))
    vi.stubGlobal('fetch', fetchMock)
    const rest: StreamChunk[] = []
    for await (const chunk of streamCodex(
      { ...minimalOptions(), signal: new AbortController().signal },
      CONNECTION,
      undefined,
      undefined,
    )) rest.push(chunk)
    expect(rest.map(chunk => chunk.type)).toEqual(['usage', 'finish'])
    expect(rest.at(-1)).toMatchObject({ type: 'finish', reason: { kind: 'stop' } })
    vi.unstubAllGlobals()
  })

  it('offloads over-budget images to placeholders', async () => {
    const bigRef = {
      attachmentId: 'sha256:cccc' as AttachmentId,
      width: 1,
      height: 1,
      mediaType: 'image/png' as const,
      bytes: 30 * 1024 * 1024,
    }
    const bounded = applyImageBounds([
      createUserMessage({ source: { kind: 'user' }, content: [{ type: 'image', attachment: bigRef }] }),
    ], undefined)
    const block = bounded[0]?.content[0]
    expect(block?.type).toBe('text')
    expect(block?.type === 'text' ? (block as { text: string }).text : '').toContain('[image omitted')
  })

  it('treats a stream without a terminal event as transport failure', async () => {
    await expect(collect(
      sseEvent({ type: 'session.created' })
      + sseEvent({ type: 'response.created', response: { id: 'r' } }),
    )).rejects.toThrow(/before a terminal response event/)
  })

  it('classifies non-2xx responses', async () => {
    const fetchMock = vi.fn(() => Promise.resolve({ ok: false, status: 401, text: () => Promise.resolve('nope') } as Response))
    vi.stubGlobal('fetch', fetchMock)
    const request = minimalOptions()
    await expect(streamCodex(request, CONNECTION, undefined, undefined).next())
      .rejects.toThrow(/rejected the sign-in credential/)
    // A failing body read on the error response still yields the status.
    const broken = vi.fn(() => Promise.resolve({
      ok: false,
      status: 500,
      text: () => Promise.reject(new Error('boom')),
    } as unknown as Response))
    vi.stubGlobal('fetch', broken)
    await expect(streamCodex(request, CONNECTION, undefined, undefined).next())
      .rejects.toThrow(/server error \(500\)/)
    const rateLimited = vi.fn(() => Promise.resolve({ ok: false, status: 429, text: () => Promise.resolve('') } as Response))
    vi.stubGlobal('fetch', rateLimited)
    await expect(streamCodex(request, CONNECTION, undefined, undefined).next())
      .rejects.toThrow(/rate limited/)
    const other = vi.fn(() => Promise.resolve({ ok: false, status: 418, text: () => Promise.resolve('') } as Response))
    vi.stubGlobal('fetch', other)
    await expect(streamCodex(request, CONNECTION, undefined, undefined).next())
      .rejects.toThrow(/request failed \(418\)/)
    vi.unstubAllGlobals()
  })

  it('refuses image input when no attachment service is mounted', async () => {
    const fetchMock = vi.fn(() => Promise.resolve({ ok: true, status: 200, body: new Response(completed, { status: 200 }).body, text: () => Promise.resolve('') } as Response))
    vi.stubGlobal('fetch', fetchMock)
    const withImage: GenerateOptions = {
      ...minimalOptions(),
      messages: [createUserMessage({
        source: { kind: 'user' },
        content: [{ type: 'image', attachment: { attachmentId: 'sha256:abc' as AttachmentId, width: 1, height: 1, mediaType: 'image/png', bytes: 1024 } }],
      })],
    }
    await expect(streamCodex(withImage, CONNECTION, undefined, undefined).next())
      .rejects.toThrow(/durable attachment service/)
    vi.unstubAllGlobals()
  })

  it('rejects an empty response body', async () => {
    const fetchMock = vi.fn(() => Promise.resolve({ ok: true, status: 200, body: null, text: () => Promise.resolve('') } as unknown as Response))
    vi.stubGlobal('fetch', fetchMock)
    await expect(streamCodex(minimalOptions(), CONNECTION, undefined, undefined).next())
      .rejects.toThrow(/empty response body/)
    vi.unstubAllGlobals()
  })

  it('refuses unknown models and image input on text-only models', async () => {
    const fetchMock = vi.fn(() => Promise.resolve({ ok: true, status: 200, body: new Response(completed, { status: 200 }).body, text: () => Promise.resolve('') } as Response))
    vi.stubGlobal('fetch', fetchMock)
    await expect(streamCodex({ ...minimalOptions(), model: 'nope' }, CONNECTION, undefined, undefined).next())
      .rejects.toThrow(/unknown model/)
    const withImage = {
      ...minimalOptions(),
      model: 'gpt-5.3-codex-spark',
      messages: [createUserMessage({
        source: { kind: 'user' },
        content: [{ type: 'image', attachment: { attachmentId: 'sha256:abc' as AttachmentId, width: 1, height: 1, mediaType: 'image/png', bytes: 1024 } }],
      })],
    }
    await expect(streamCodex(withImage, CONNECTION, undefined, undefined).next())
      .rejects.toThrow(/does not accept image input/)
    vi.unstubAllGlobals()
  })
})

describe('request serialization', () => {
  it('builds the wire body: instructions, input items, tools, and reasoning effort', async () => {
    let captured: { url: string; body: string } | undefined
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      captured = { url: typeof input === 'string' ? input : 'href' in input ? input.href : input.url, body: typeof init?.body === 'string' ? init.body : '' }
      return Promise.resolve({ ok: true, status: 200, body: new Response(completed, { status: 200 }).body, text: () => Promise.resolve('') } as Response)
    })
    vi.stubGlobal('fetch', fetchMock)
    const request: GenerateOptions = {
      ...minimalOptions(),
      system: 'Be exact.',
      reasoningEffort: ReasoningEffortId('xhigh'),
      temperature: 0.2,
      tools: [{ name: 'read', description: 'Read a file', parameters: { type: 'object' } }],
      sessionId: 'session-1234567890abcdef' as Branded<'SessionId'>,
    }
    await streamCodex(request, CONNECTION, undefined, undefined).next()
    const url = captured?.url ?? ''
    expect(url).toContain('/codex/responses')
    const body = JSON.parse(captured?.body ?? '{}') as Record<string, unknown>
    expect(body.model).toBe('gpt-5.4')
    expect(body.store).toBe(false)
    expect(body.stream).toBe(true)
    expect(body.instructions).toBe('Be exact.')
    expect(body.input).toEqual([{ role: 'user', content: [{ type: 'input_text', text: 'hi' }] }])
    expect(body.tools).toEqual([{ type: 'function', name: 'read', description: 'Read a file', parameters: { type: 'object' } }])
    expect(body.temperature).toBe(0.2)
    expect(body.reasoning).toEqual({ effort: 'xhigh', summary: 'auto' })
    expect(body.prompt_cache_key).toBe('session-1234567890abcdef')
    expect(fetchMock.mock.calls[0]?.[1]?.headers).toMatchObject({
      Authorization: 'Bearer at',
      'chatgpt-account-id': 'acct_1',
      'OpenAI-Beta': 'responses=experimental',
      'session-id': 'session-1234567890abcdef',
    })
    expect(body.include).toEqual(['reasoning.encrypted_content'])
    // An effort the catalog does not map is omitted from the request.
    const unmapped: GenerateOptions = {
      ...minimalOptions(),
      reasoningEffort: ReasoningEffortId('off'),
    }
    await streamCodex(unmapped, CONNECTION, undefined, undefined).next()
    const unmappedBody = JSON.parse(captured?.body ?? '{}') as Record<string, unknown>
    expect(unmappedBody.reasoning).toBeUndefined()
    vi.unstubAllGlobals()
  })

  it('serializes tool results as function_call_output items', async () => {
    let capturedBody = ''
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = typeof init?.body === 'string' ? init.body : ''
      return Promise.resolve({ ok: true, status: 200, body: new Response(completed, { status: 200 }).body, text: () => Promise.resolve('') } as Response)
    })
    vi.stubGlobal('fetch', fetchMock)
    const user = createUserMessage({
      source: { kind: 'user' },
      content: [
        { type: 'text', text: 'see the result' },
        { type: 'reasoning', text: 'quiet' },
      ],
    })
    const toolResult = createToolResultMessage({
      callId: ToolCallId('call_9'),
      isError: false,
      content: [
        { type: 'text', text: 'the output' },
        { type: 'tool-result', toolCallId: ToolCallId('call_1'), isError: false, content: [{ type: 'text', text: 'nested' }] },
      ],
    })
    const request: GenerateOptions = {
      ...minimalOptions(),
      messages: [user, toolResult, createToolResultMessage({
        callId: ToolCallId('call_12'),
        isError: false,
        content: [{ type: 'reasoning', text: 'quiet' }],
      })],
    }
    await streamCodex(request, CONNECTION, undefined, undefined).next()
    const body = JSON.parse(capturedBody) as { input: unknown[] }
    expect(body.input[0]).toEqual({ role: 'user', content: [{ type: 'input_text', text: 'see the result' }] })
    expect(body.input[1]).toEqual({
      type: 'function_call_output',
      call_id: 'call_9',
      // The nested tool result contributes its text.
      output: 'the output\nnested',
    })
    // A tool result with no text and no images resolves to the placeholder.
    expect(body.input[2]).toEqual({
      type: 'function_call_output',
      call_id: 'call_12',
      output: '(no tool output)',
    })
    vi.unstubAllGlobals()
  })

  it('serializes assistant history, folds system text into instructions, and drops reasoning replay', async () => {
    let capturedBody = ''
    const fetchMock = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => {
      capturedBody = typeof init?.body === 'string' ? init.body : ''
      return Promise.resolve({ ok: true, status: 200, body: new Response(completed, { status: 200 }).body, text: () => Promise.resolve('') } as Response)
    })
    vi.stubGlobal('fetch', fetchMock)
    const assistant: GenerateOptions['messages'][number] = {
      id: 'msg_1' as never,
      role: 'assistant',
      source: { kind: 'model', provider: 'p', model: 'm' },
      content: [
        { type: 'text', text: 'done' },
        { type: 'tool-call', id: ToolCallId('call_2'), name: 'read', arguments: '{"f":"b"}' },
        { type: 'reasoning', text: 'quiet thinking' },
      ],
    }
    const systemMessage: GenerateOptions['messages'][number] = {
      id: 'msg_0' as never,
      role: 'system',
      source: { kind: 'user' },
      content: [{ type: 'text', text: 'Fold me in.' }],
    }
    const emptySystem: GenerateOptions['messages'][number] = {
      id: 'msg_00' as never,
      role: 'system',
      source: { kind: 'user' },
      content: [{ type: 'text', text: '' }],
    }
    const request: GenerateOptions = {
      ...minimalOptions(),
      system: 'Be exact.',
      messages: [systemMessage, emptySystem, assistant],
    }
    await streamCodex(request, CONNECTION, undefined, undefined).next()
    const body = JSON.parse(capturedBody) as { instructions: string; input: unknown[] }
    // System-role history joins the instructions; the assistant's own text
    // and tool call replay as items; reasoning blocks are dropped.
    expect(body.instructions).toBe('Be exact.\n\nFold me in.')
    expect(body.input[0]).toEqual({
      type: 'message',
      role: 'assistant',
      content: [{ type: 'output_text', text: 'done', annotations: [] }],
      status: 'completed',
      id: 'msg_msg_1',
      phase: 'final_answer',
    })
    expect(body.input[1]).toEqual({
      type: 'function_call',
      call_id: 'call_2',
      id: 'fc_call_2',
      name: 'read',
      arguments: '{"f":"b"}',
    })
    expect(body.input).toHaveLength(2)
    vi.unstubAllGlobals()
  })
})




