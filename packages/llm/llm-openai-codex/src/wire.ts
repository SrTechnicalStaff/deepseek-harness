/**
 * The ChatGPT (OpenAI Codex) responses-protocol wire surface this package
 * speaks natively: request serialization, the SSE stream, and the translation
 * of wire events into harness `StreamChunk` values. The endpoint, headers,
 * body shape, and event vocabulary were verified against the MIT-licensed
 * `@earendil-works/pi-ai` codex implementation, which this package replaces
 * rather than imports.
 *
 * @module dsh-llm-openai-codex/wire
 */

import { EventSourceParserStream } from 'eventsource-parser/stream'
import {
  contentHasImage,
  LlmError,
  offloadedImageText,
  offloadRequestImagesWithPolicy,
  requestImageHandleText,
  ToolCallId,
} from '@deepseek-ai/dsh-llm'
import type {
  ContentBlock,
  FinishReason,
  GenerateOptions,
  ImageAttachmentAccessResolver,
  RequestImageOffloadPolicy,
  StreamChunk,
  TokenUsage,
  ToolSchema,
} from '@deepseek-ai/dsh-llm'
import type {
  AttachmentId,
  AttachmentStore,
  ImageAttachmentRef,
  ImageRequestPolicy,
  RequestImageAttachment,
} from '@deepseek-ai/dsh-attachment'
import type { Message } from '@deepseek-ai/dsh-llm'
import { CODEX_CATALOG_BY_ID } from './catalog.ts'

/** The ChatGPT backend base URL. */
export const DEFAULT_CODEX_BASE_URL = 'https://chatgpt.com/backend-api'

/** The Responses-API path the codex backend serves over SSE. */
export function codexResponsesUrl(baseURL: string | undefined): string {
  const raw = baseURL === undefined || baseURL.trim().length === 0
    ? DEFAULT_CODEX_BASE_URL
    : baseURL
  const normalized = raw.replace(/\/+$/, '')
  if (normalized.endsWith('/codex/responses')) return normalized
  if (normalized.endsWith('/codex')) return `${normalized}/responses`
  return `${normalized}/codex/responses`
}

/** One streaming request's connection facts. */
export interface CodexWireConnection {
  /** The access token authenticating the request. */
  readonly accessToken: string
  /** The account id carried in `chatgpt-account-id`. */
  readonly accountId: string
  /** Endpoint base; defaults to the ChatGPT backend. */
  readonly baseURL?: string
}

/** Request-image budgets for the codex route. */
export const REQUEST_IMAGE_POLICY: ImageRequestPolicy = {
  maxPixels: 4_194_304, // 2048 by 2048
  maxBytes: 1_048_576, // 1 MiB encoded target
}
export const MAX_REQUEST_IMAGE_BYTES = 20 * 1024 * 1024 // accumulated base64 payload
const IMAGE_OFFLOAD_BYTE_QUANTUM = 4 * 1024 * 1024

/** One wire event, named by its JSON `type`. */
interface CodexWireEvent {
  readonly type: string
  [key: string]: unknown
}

/** Read one string-typed wire field. */
function wireField(event: { [key: string]: unknown }, key: string): string | undefined {
  const value = event[key]
  return typeof value === 'string' ? value : undefined
}

/** Read one object-typed wire field. */
function wireObject(event: { [key: string]: unknown }, key: string): Record<string, unknown> | undefined {
  const value = event[key]
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : undefined
}

/** Read one array-typed wire field. */
function wireList(event: { [key: string]: unknown }, key: string): readonly Record<string, unknown>[] {
  const value = event[key]
  return Array.isArray(value) ? value.filter(entry => typeof entry === 'object' && entry !== null) as Record<string, unknown>[] : []
}

/** One open output slot: the harness block index plus the scratch state. */
interface OutputSlot {
  /** Harness block index (counts only blocks the harness sees). */
  readonly contentIndex: number
  readonly kind: 'text' | 'reasoning' | 'tool-call'
  text?: string
  argumentsDelta?: string
  /** Always present from slot creation; wire events may still override. */
  readonly id: string
  readonly name: string
}

/**
 * Stream one codex request as harness chunks. This generator owns the wire
 * loop: it performs the SSE request, parses events, and yields
 * block-start/delta/end, usage, and finish chunks before returning.
 * @param options - the fully-assembled harness request.
 * @param connection - token, account, and endpoint.
 * @param attachments - optional durable attachment store for request images.
 * @param resolveAccess - optional execution-world image resolver.
 * @returns the chunk stream; ends with exactly one `usage` then `finish`.
 */
export async function* streamCodex(
  options: GenerateOptions,
  connection: CodexWireConnection,
  attachments: AttachmentStore | undefined,
  resolveAccess: ((ref: ImageAttachmentRef) => ReturnType<ImageAttachmentAccessResolver>) | undefined,
): AsyncGenerator<StreamChunk> {
  const model = CODEX_CATALOG_BY_ID.get(options.model)
  if (model === undefined) {
    throw new LlmError(`unknown model "${options.model}" for provider openai-codex`, 'UNKNOWN_MODEL')
  }
  // Bounds first: the projected history is what images are collected and
  // serialized from, so a removed occurrence cannot resurface.
  const messages = applyImageBounds(options.messages, resolveAccess)
  const hasImages = messages.some(message => contentHasImage(message.content))
  if (hasImages && !model.input.includes('image')) {
    throw new LlmError(`ChatGPT model "${options.model}" does not accept image input`, 'UNSUPPORTED_CONTENT')
  }
  let requestImages: Map<AttachmentId, RequestImageAttachment> | undefined
  if (hasImages) {
    if (attachments === undefined) {
      throw new LlmError(
        'ChatGPT image conversion requires the durable attachment service',
        'UNSUPPORTED_CONTENT',
      )
    }
    requestImages = await prepareRequestImages(messages, attachments, REQUEST_IMAGE_POLICY, options.signal)
  }

  const body = buildRequestBody(
    options,
    messages,
    model.input.includes('image'),
    requestImages,
    resolveAccess,
  )
  const cacheKey = options.sessionId === undefined ? undefined : String(options.sessionId).slice(0, 64)
  const headers: Record<string, string> = {
    'Authorization': `Bearer ${connection.accessToken}`,
    'chatgpt-account-id': connection.accountId,
    'OpenAI-Beta': 'responses=experimental',
    'accept': 'text/event-stream',
    'content-type': 'application/json',
    'originator': 'dsh-harness',
  }
  if (cacheKey !== undefined) {
    headers['session-id'] = cacheKey
    headers['x-client-request-id'] = cacheKey
  }

  const response = await fetch(codexResponsesUrl(connection.baseURL), {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    ...(options.signal === undefined ? {} : { signal: options.signal }),
  })
  if (!response.ok) {
    throw classifyResponseError(response.status, await response.text().catch(() => ''))
  }
  if (response.body === null) {
    throw new LlmError('ChatGPT returned an empty response body', 'TRANSPORT')
  }

  const slots = new Map<number, OutputSlot>()
  let contentIndex = 0
  let sawToolCall = false
  let responseId: string | undefined
  let usage: TokenUsage | undefined
  let sawTerminal = false

  for await (const event of parseSse(response.body, options.signal)) {
    const outputIndex = typeof event.output_index === 'number' ? event.output_index : 0
    switch (event.type) {
      case 'response.created': {
        const created = wireObject(event, 'response')
        if (created !== undefined) {
          const id = wireField(created, 'id')
          if (id !== undefined) responseId = id
        }
        break
      }
      case 'response.output_item.added': {
        const item = wireObject(event, 'item')
        if (item === undefined) break
        const kind = wireField(item, 'type')
        if (kind === 'message') {
          slots.set(outputIndex, { contentIndex, kind: 'text', id: '', name: '' })
          yield { type: 'block-start', index: contentIndex, blockType: 'text' }
          contentIndex += 1
        } else if (kind === 'reasoning') {
          slots.set(outputIndex, { contentIndex, kind: 'reasoning', id: '', name: '' })
          yield { type: 'block-start', index: contentIndex, blockType: 'reasoning' }
          contentIndex += 1
        } else if (kind === 'function_call' || kind === 'custom_tool_call') {
          sawToolCall = true
          slots.set(outputIndex, {
            contentIndex,
            kind: 'tool-call',
            id: wireField(item, 'call_id') ?? '',
            name: wireField(item, 'name') ?? '',
          })
          yield { type: 'block-start', index: contentIndex, blockType: 'tool-call' }
          contentIndex += 1
        }
        break
      }
      case 'response.reasoning_summary_text.delta':
      case 'response.reasoning_text.delta': {
        const slot = slots.get(outputIndex)
        if (slot?.kind === 'reasoning') {
          const delta = wireField(event, 'delta') ?? ''
          slot.text = (slot.text ?? '') + delta
          yield { type: 'reasoning-delta', index: slot.contentIndex, text: delta }
        }
        break
      }
      case 'response.reasoning_summary_part.done': {
        const slot = slots.get(outputIndex)
        if (slot?.kind === 'reasoning') {
          yield { type: 'reasoning-delta', index: slot.contentIndex, text: '\n\n' }
        }
        break
      }
      case 'response.output_text.delta':
      case 'response.refusal.delta': {
        const slot = slots.get(outputIndex)
        if (slot?.kind === 'text') {
          const delta = wireField(event, 'delta') ?? ''
          slot.text = (slot.text ?? '') + delta
          yield { type: 'text-delta', index: slot.contentIndex, text: delta }
        }
        break
      }
      case 'response.function_call_arguments.delta': {
        const slot = slots.get(outputIndex)
        if (slot?.kind === 'tool-call') {
          const delta = wireField(event, 'delta') ?? ''
          slot.argumentsDelta = (slot.argumentsDelta ?? '') + delta
          yield {
            type: 'tool-call-delta',
            index: slot.contentIndex,
            id: ToolCallId(slot.id),
            ...(slot.name.length > 0 ? { name: slot.name } : {}),
            argumentsDelta: delta,
          }
        }
        break
      }
      case 'response.function_call_arguments.done': {
        const slot = slots.get(outputIndex)
        if (slot?.kind === 'tool-call') {
          const current = slot.argumentsDelta ?? ''
          const text = wireField(event, 'arguments') ?? ''
          const delta = text.startsWith(current) ? text.slice(current.length) : text
          if (delta.length > 0) {
            yield {
              type: 'tool-call-delta',
              index: slot.contentIndex,
              id: ToolCallId(slot.id),
              ...(slot.name.length > 0 ? { name: slot.name } : {}),
              argumentsDelta: delta,
            }
          }
          slot.argumentsDelta = text
        }
        break
      }
      case 'response.output_item.done': {
        const item = wireObject(event, 'item')
        if (item === undefined) break
        const kind = wireField(item, 'type')
        const slot = slots.get(outputIndex)
        if (kind === 'message' && slot?.kind === 'text') {
          const text = wireList(item, 'content').map((block) => {
            const value = wireField(block, 'text')
            if (value !== undefined) return value
            return wireField(block, 'refusal') ?? ''
          }).join('')
          yield { type: 'block-end', index: slot.contentIndex, block: { type: 'text', text } }
          slots.delete(outputIndex)
        } else if (kind === 'reasoning' && slot?.kind === 'reasoning') {
          const summary = wireList(item, 'content').map(block => wireField(block, 'text') ?? '').join('\n\n')
          yield {
            type: 'block-end',
            index: slot.contentIndex,
            block: { type: 'reasoning', text: summary.length > 0 ? summary : (slot.text ?? '') },
          }
          slots.delete(outputIndex)
        } else if ((kind === 'function_call' || kind === 'custom_tool_call') && slot?.kind === 'tool-call') {
          const argumentsRaw = wireField(item, 'arguments')
          const text = argumentsRaw ?? JSON.stringify(item['arguments'] ?? {})
          yield {
            type: 'block-end',
            index: slot.contentIndex,
            block: {
              type: 'tool-call',
              id: ToolCallId(wireField(item, 'call_id') ?? slot.id),
              name: wireField(item, 'name') ?? slot.name,
              arguments: text,
            },
          }
          slots.delete(outputIndex)
        }
        break
      }
      case 'response.failed': {
        sawTerminal = true
        const response = wireObject(event, 'response')
        const error = response === undefined ? undefined : wireObject(response, 'error')
        const code = error === undefined ? undefined : wireField(error, 'code')
        const message = error === undefined ? undefined : wireField(error, 'message')
        throw new LlmError(
          `ChatGPT response failed: ${error === undefined ? 'no error details' : `${code ?? 'unknown'}: ${message ?? 'no message'}`}`,
          'SERVER',
        )
      }
      case 'error': {
        throw new LlmError(`ChatGPT stream error: ${wireField(event, 'message') ?? ''}`, 'TRANSPORT')
      }
      case 'response.incomplete':
      case 'response.completed':
      case 'response.done': {
        sawTerminal = true
        const payload = wireObject(event, 'response')
        const status = payload === undefined ? wireField(event, 'status') : wireField(payload, 'status')
        const incomplete = payload === undefined ? undefined : wireObject(payload, 'incomplete_details')
        const id = payload === undefined ? undefined : wireField(payload, 'id')
        if (id !== undefined) responseId = id
        if (payload !== undefined && payload['usage'] !== undefined) usage = mapUsage(payload['usage'])
        yield { type: 'usage', usage: usage ?? zeroUsage() }
        yield {
          type: 'finish',
          reason: mapStop(status, incomplete, sawToolCall),
          ...responseId === undefined ? {} : { replayState: { response: { responseId } } },
        }
        return
      }
      default:
        // Other event kinds need no harness translation; unknown kinds are
        // forward compatibility.
        break
    }
  }
  // A stream that ends before any event (an empty body) never enters the
  // loop, so the terminal check is reachable despite every in-loop terminal
  // returning.
  /* v8 ignore start -- every in-loop terminal returns, so the fall-through
     always throws; the flag stays for the empty-stream and default cases */
  // oxlint-disable-next-line no-unnecessary-condition -- an empty stream reaches this with sawTerminal false
  if (!sawTerminal) {
    throw new LlmError('ChatGPT stream ended before a terminal response event', 'TRANSPORT')
  }
  /* v8 ignore stop */
}

/** Map a terminal status to the harness finish reason. */
function mapStop(
  status: string | undefined,
  incomplete: Record<string, unknown> | undefined,
  hadToolCall: boolean,
): FinishReason {
  const reason = incomplete === undefined ? undefined : wireField(incomplete, 'reason')
  if (status === 'completed') {
    return hadToolCall ? { kind: 'tool-calls' } : { kind: 'stop' }
  }
  if (status === 'incomplete') {
    if (reason === 'max_output_tokens') return { kind: 'max-tokens' }
    return {
      kind: 'error',
      failure: {
        message: reason !== undefined ? `Response incomplete: ${reason}` : 'Response incomplete without a provider reason',
        code: 'PROVIDER_ERROR',
      },
    }
  }
  if (status === 'failed' || status === 'cancelled') {
    return {
      kind: 'error',
      failure: {
        message: `ChatGPT response ended with status ${status}`,
        code: 'PROVIDER_ERROR',
      },
    }
  }
  // `in_progress` / `queued` terminals map to a completed stop like the
  // reference implementation.
  return { kind: 'stop' }
}

/** Map a terminal usage payload to harness token counts (cached tokens are disjoint). */
function mapUsage(payload: unknown): TokenUsage {
  const usage = payload as {
    input_tokens?: unknown
    output_tokens?: unknown
    total_tokens?: unknown
    input_tokens_details?: { cached_tokens?: unknown; cache_write_tokens?: unknown }
    output_tokens_details?: { reasoning_tokens?: unknown }
  }
  const cached = Number(usage.input_tokens_details?.cached_tokens ?? 0)
  const cacheWrite = Number(usage.input_tokens_details?.cache_write_tokens ?? 0)
  const reasoning = Number(usage.output_tokens_details?.reasoning_tokens ?? 0)
  return {
    inputTokens: Math.max(0, Number(usage.input_tokens ?? 0) - cached - cacheWrite),
    outputTokens: Number(usage.output_tokens ?? 0),
    ...Number(usage.total_tokens ?? 0) > 0 ? { totalTokens: Number(usage.total_tokens) } : {},
    ...cached > 0 ? { cacheReadTokens: cached } : {},
    ...cacheWrite > 0 ? { cacheWriteTokens: cacheWrite } : {},
    ...reasoning > 0 ? { reasoningTokens: reasoning } : {},
  }
}

/** Zero usage for a terminal that never reported counts. */
function zeroUsage(): TokenUsage {
  return { inputTokens: 0, outputTokens: 0 }
}

/** Build the wire request body. */
function buildRequestBody(
  options: GenerateOptions,
  messages: readonly Message[],
  modelAcceptsImages: boolean,
  requestImages: Map<AttachmentId, RequestImageAttachment> | undefined,
  resolveAccess: ((ref: ImageAttachmentRef) => ReturnType<ImageAttachmentAccessResolver>) | undefined,
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    model: options.model,
    store: false,
    stream: true,
    instructions: instructionsOf(options),
    input: serializeMessages(messages, requestImages, resolveAccess, modelAcceptsImages),
    text: { verbosity: 'low' },
    include: ['reasoning.encrypted_content'],
    tool_choice: 'auto',
    parallel_tool_calls: true,
  }
  if (options.temperature !== undefined) body.temperature = options.temperature
  const tools = serializeTools(options.tools)
  if (tools.length > 0) body.tools = tools
  const model = CODEX_CATALOG_BY_ID.get(options.model)
  if (options.reasoningEffort !== undefined && model !== undefined) {
    const wire = model.reasoningMap[String(options.reasoningEffort)]
    if (wire !== undefined) body.reasoning = { effort: wire, summary: 'auto' }
  }
  if (options.sessionId !== undefined) {
    // ChatGPT prompt-cache keys are ≤ 64 characters; the session id is a
    // stable per-session brand, so it doubles as the cache key.
    body.prompt_cache_key = String(options.sessionId).slice(0, 64)
  }
  return body
}

/** The system prompt: the request `instructions`, with system-role history appended. */
function instructionsOf(options: GenerateOptions): string {
  const parts: string[] = []
  if (options.system !== undefined && options.system.length > 0) parts.push(options.system)
  for (const message of options.messages) {
    if (message.role !== 'system') continue
    const text = message.content.filter(block => block.type === 'text')
      .map(block => (block as { text: string }).text).join('')
    if (text.length > 0) parts.push(text)
  }
  const joined = parts.join('\n\n')
  return joined.length > 0 ? joined : 'You are a helpful assistant.'
}

/** Serialize harness messages into Responses `input` items. */
function serializeMessages(
  messages: readonly Message[],
  requestImages: Map<AttachmentId, RequestImageAttachment> | undefined,
  resolveAccess: ((ref: ImageAttachmentRef) => ReturnType<ImageAttachmentAccessResolver>) | undefined,
  modelAcceptsImages: boolean,
): unknown[] {
  const input: unknown[] = []
  for (const message of messages) {
    if (message.role === 'user') {
      const content: unknown[] = []
      for (const block of message.content) {
        if (block.type === 'text' && block.text.length > 0) {
          content.push({ type: 'input_text', text: block.text })
        } else if (block.type === 'image' && requestImages !== undefined && modelAcceptsImages) {
          const version = requestImages.get(block.attachment.attachmentId)
          /* v8 ignore next 2 -- the request map is built from the same
             projected messages, so every retained occurrence has a version */
          if (version !== undefined) {
            content.push({
              type: 'text',
              text: requestImageHandleText(block.attachment, version, resolveAccess?.(block.attachment)),
            })
            content.push({
              type: 'input_image',
              detail: 'auto',
              image_url: `data:${version.mediaType};base64,${Buffer.from(version.data).toString('base64')}`,
            })
          }
        } else if (block.type === 'tool-result') {
          // Tool results are their own Responses items, not user content.
          input.push({
            type: 'function_call_output',
            call_id: String(block.toolCallId),
            output: toolResultOutput(block.content, requestImages, modelAcceptsImages),
          })
        }
      }
      if (content.length > 0) input.push({ role: 'user', content })
    } else if (message.role === 'assistant') {
      for (const block of message.content) {
        if (block.type === 'text' && block.text.length > 0) {
          input.push({
            type: 'message',
            role: 'assistant',
            content: [{ type: 'output_text', text: block.text, annotations: [] }],
            status: 'completed',
            id: `msg_${String(message.id)}`.slice(0, 64),
            phase: 'final_answer',
          })
        } else if (block.type === 'tool-call') {
          input.push({
            type: 'function_call',
            call_id: String(block.id),
            id: `fc_${String(block.id)}`.slice(0, 64),
            name: block.name,
            arguments: block.arguments,
          })
        }
        // Reasoning blocks in history are not replayed: the Responses API
        // expects encrypted reasoning payloads, which the harness does not
        // retain; the provider re-reasons at request time.
      }
    }
    // System-role messages folded into `instructions` above.
  }
  return input
}

/** One tool result's `function_call_output` value: text, images, or "(no tool output)". */
function toolResultOutput(
  blocks: readonly ContentBlock[],
  requestImages: Map<AttachmentId, RequestImageAttachment> | undefined,
  modelAcceptsImages: boolean,
): unknown {
  const texts: string[] = []
  const images: unknown[] = []
  for (const block of blocks) {
    if (block.type === 'text') {
      texts.push(block.text)
    } else if (block.type === 'image' && requestImages !== undefined && modelAcceptsImages) {
      const version = requestImages.get(block.attachment.attachmentId)
      /* v8 ignore next 2 -- the request map is built from the same projected
         messages, so every retained occurrence has a version */
      if (version !== undefined) {
        images.push({
          type: 'input_image',
          detail: 'auto',
          image_url: `data:${version.mediaType};base64,${Buffer.from(version.data).toString('base64')}`,
        })
      }
    } else if (block.type === 'tool-result') {
      const nested = toolResultOutput(block.content, requestImages, modelAcceptsImages)
      if (typeof nested === 'string') {
        /* v8 ignore next 2 -- an empty result resolves to the "(no tool
           output)" placeholder, so the accumulated text is never empty */
        if (nested.length > 0) texts.push(nested)
      } else {
        images.push(...(nested as unknown[]))
      }
    }
  }
  const text = texts.join('\n')
  if (images.length === 0) {
    return text.length > 0 ? text : '(no tool output)'
  }
  const output: unknown[] = []
  if (text.length > 0) output.push({ type: 'input_text', text })
  output.push(...images)
  return output
}

/** Serialize harness tools into the Responses `tools` list. */
function serializeTools(tools: readonly ToolSchema[] | undefined): unknown[] {
  return (tools ?? []).map(tool => ({
    type: 'function',
    name: tool.name,
    description: tool.description,
    parameters: tool.parameters,
  }))
}

/** Collect every durable image reference in request order. */
function collectImageRefs(blocks: readonly ContentBlock[], refs: Map<AttachmentId, ImageAttachmentRef>): void {
  for (const block of blocks) {
    if (block.type === 'image') refs.set(block.attachment.attachmentId, block.attachment)
    else if (block.type === 'tool-result') collectImageRefs(block.content, refs)
  }
}

/** Read one request version per attachment through the durable store. */
async function prepareRequestImages(
  messages: readonly Message[],
  attachments: AttachmentStore,
  policy: ImageRequestPolicy,
  signal?: AbortSignal,
): Promise<Map<AttachmentId, RequestImageAttachment>> {
  const refs = new Map<AttachmentId, ImageAttachmentRef>()
  for (const message of messages) collectImageRefs(message.content, refs)
  const ordered = [...refs.values()]
  const prepared = await Promise.all(ordered.map(ref => attachments.readImageRequest(ref, policy, signal)))
  return new Map(ordered.map((ref, index) => [
    ref.attachmentId,
    prepared[index] as RequestImageAttachment,
  ]))
}

/**
 * The request-image offload policy bounding the accumulated base64 payload.
 * @param messages - the durable request history.
 * @param resolveAccess - optional execution-world image resolver for placeholders.
 * @returns the projected history with oldest images replaced by placeholders.
 */
export function applyImageBounds(
  messages: readonly Message[],
  resolveAccess: ((ref: ImageAttachmentRef) => ReturnType<ImageAttachmentAccessResolver>) | undefined,
): readonly Message[] {
  const policy: RequestImageOffloadPolicy = {
    representation: 'base64',
    maxBytes: MAX_REQUEST_IMAGE_BYTES,
    byteQuantum: IMAGE_OFFLOAD_BYTE_QUANTUM,
    byteLength: (ref: ImageAttachmentRef) => Math.ceil(ref.bytes / 3) * 4,
    placeholder: (ref: ImageAttachmentRef) => offloadedImageText(ref, resolveAccess?.(ref)),
  }
  return offloadRequestImagesWithPolicy(messages, policy)
}

/** Parse the SSE body into wire events, honoring the caller signal. */
async function* parseSse(
  body: ReadableStream<BufferSource>,
  signal: AbortSignal | undefined,
): AsyncGenerator<CodexWireEvent> {
  const events = body
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(new EventSourceParserStream())
  for await (const { data } of events) {
    const event = parseEventJson(data)
    if (event !== undefined) yield event
    if (signal?.aborted === true) return
  }
}

/** Parse one SSE data payload into a wire event. */
function parseEventJson(data: string): CodexWireEvent | undefined {
  const trimmed = data.trim()
  if (trimmed.length === 0 || trimmed === '[DONE]') return undefined
  try {
    const parsed = JSON.parse(trimmed) as CodexWireEvent
    return typeof parsed.type === 'string' ? parsed : undefined
  } catch {
    return undefined
  }
}

/** Classify a non-2xx response into a harness failure. */
function classifyResponseError(status: number, text: string): LlmError {
  const detail = text.length > 0 ? `: ${text.slice(0, 300)}` : ''
  if (status === 401 || status === 403) {
    return new LlmError(`ChatGPT rejected the sign-in credential (${String(status)})${detail}`, 'AUTH')
  }
  if (status === 429) {
    return new LlmError(`ChatGPT rate limited (429)${detail}`, 'RATE_LIMIT')
  }
  if (status >= 500) {
    return new LlmError(`ChatGPT server error (${String(status)})${detail}`, 'SERVER')
  }
  return new LlmError(`ChatGPT request failed (${String(status)})${detail}`, 'TRANSPORT')
}


