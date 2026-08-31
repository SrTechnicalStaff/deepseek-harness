/**
 * Engine-owned wire-compatibility switches, moved verbatim from
 * `llm-pi-ai/src/catalog.ts` PiAiCompatProfile (D-V07). No catalog route
 * changes wire behavior in migration; the engine pins the same vocabulary with
 * wire-identical behavior, now owned by the first-party transport.
 *
 * @module dsh-llm-engine/types
 */

/** One request modality the engine may accept. */
export type EngineModality = 'text' | 'image'

/** Reasoning dispatch wire formats. */
export type EngineThinkingFormat =
  | 'openai'
  | 'deepseek'
  | 'openrouter'
  | 'together'
  | 'baseten'
  | 'zai'
  | 'qwen'
  | 'chat-template'
  | 'qwen-chat-template'
  | 'string-thinking'
  | 'ant-ling'

/** Output-cap field spellings. */
export type EngineMaxTokensField = 'max_completion_tokens' | 'max_tokens'

/** Prompt-cache marker conventions. */
export type EngineCacheControlFormat = 'anthropic'

/** Engine-owned compat profile, wire-identical to PiAiCompatProfile. */
export interface EngineCompatProfile {
  supportsStore?: boolean
  supportsDeveloperRole?: boolean
  supportsReasoningEffort?: boolean
  supportsUsageInStreaming?: boolean
  supportsFinishReason?: boolean
  maxTokensField?: EngineMaxTokensField
  requiresToolResultName?: boolean
  requiresAssistantAfterToolResult?: boolean
  requiresThinkingAsText?: boolean
  requiresReasoningContentOnAssistantMessages?: boolean
  thinkingFormat?: EngineThinkingFormat
  chatTemplateKwargs?: Record<string, unknown>
  chatTemplateArgs?: Record<string, unknown>
  supportsThinkingTokenBudget?: boolean
  supportsStrictMode?: boolean
  cacheControlFormat?: EngineCacheControlFormat
  supportsLongCacheRetention?: boolean
  supportsEagerToolInputStreaming?: boolean
  supportsCacheControlOnTools?: boolean
  supportsTemperature?: boolean
  forceAdaptiveThinking?: boolean
  allowEmptySignature?: boolean
  supportsStrictTools?: boolean
}

/** Supported wire protocols for the first-party engine (D-V06). */
export type EngineApi = 'openai-completions' | 'openai-responses' | 'anthropic-messages'

/** All engine protocols. */
export const ENGINE_APIS: readonly EngineApi[] = [
  'openai-completions',
  'openai-responses',
  'anthropic-messages',
]
