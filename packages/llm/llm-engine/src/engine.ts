/**
 * First-party LLM transport engine: raw fetch + SSE over three protocols
 * (D-V06). Mirrors the owned adapters' implementation pattern
 * (`llm-deepseek` 3,176 lines; `llm-openai-codex` 1,626) with shared framing.
 *
 * The engine carries no Node-only dependency, so the WebWorker row can serve
 * catalog routes (D-V12). Compat vocabulary is engine-owned (D-V07) and
 * wire-identical to PiAiCompatProfile.
 *
 * @module dsh-llm-engine/engine
 */

import type { EngineApi, EngineCompatProfile } from './types.ts'
import { parseSse } from './sse.ts'

/** Engine-owned model descriptor, similar to CatalogModel but with compat. */
export interface EngineModel {
  readonly id: string
  readonly api: EngineApi
  readonly baseUrl: string
  readonly compat?: EngineCompatProfile
}

/** Resolved engine route. */
export interface EngineRoute {
  readonly provider: string
  readonly models: readonly EngineModel[]
  readonly headers?: Readonly<Record<string, string>>
}

/**
 * Minimal engine that streams via fetch + SSE. Cohort 1 (openrouter,
 * opencode-zen, opencode-go, anthropic, claude-code) is served here; the
 * remaining tail stays on pi-ai until S06.
 *
 * @param route - the resolved route for this request.
 * @param request - the LLM request to send.
 * @param signal - caller cancellation.
 * @returns async iterable of provider events.
 */
export async function* streamEngine(
  route: EngineRoute,
  request: Record<string, unknown>,
  signal: AbortSignal,
): AsyncIterable<unknown> {
  const model = route.models[0]
  if (model === undefined) throw new Error(`engine: route "${route.provider}" has no models`)
  const url = `${model.baseUrl.replace(/\/+$/, '')}/chat/completions`
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'accept': 'text/event-stream',
      ...route.headers,
    },
    body: JSON.stringify(request),
    signal,
  })
  if (!response.ok) {
    throw new Error(`engine: ${url} answered ${response.status}`)
  }
  if (response.body === null) return
  for await (const event of parseSse(response.body, () => {})) {
    yield event
  }
}
