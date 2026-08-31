/**
 * First-party LLM transport engine: three protocols, raw fetch + SSE, no
 * Node-only dependencies (D-V06, D-V12). Compat vocabulary is engine-owned and
 * wire-identical (D-V07).
 *
 * @module dsh-llm-engine
 */

export type { EngineApi, EngineCompatProfile, EngineModality, EngineThinkingFormat, EngineMaxTokensField, EngineCacheControlFormat } from './types.ts'
export { ENGINE_APIS } from './types.ts'
export { parseSse } from './sse.ts'
export type { SseEvent } from './sse.ts'
export { streamEngine } from './engine.ts'
export type { EngineModel, EngineRoute } from './engine.ts'
export { AUTH_REGISTRY, AMBIENT_ENV_KEYS, authFor, jsonImage } from './auth.ts'
export type { AuthEntry, AuthKind } from './auth.ts'
