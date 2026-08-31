/**
 * First-party LLM catalog types. Every field that reaches a provider request
 * is typed here; the sync script validates vendored JSON against these shapes,
 * and the drift gates in this module fail compilation when upstream adds a value
 * that has not been classified.
 *
 * @module dsh-llm-catalog/types
 */

/** Request modalities a model may accept. */
export type CatalogModality = 'text' | 'image'

/** Drift gate over {@link CatalogModality}. */
const MODALITY_GATE = {
  text: true,
  image: true,
} as const satisfies Record<CatalogModality, true>

/** All modalities the catalog may declare. */
export const CATALOG_MODALITIES = Object.keys(MODALITY_GATE) as readonly CatalogModality[]

/** Thinking levels in canonical escalation order. */
export type CatalogThinkingLevel = 'off' | 'minimal' | 'low' | 'medium' | 'high' | 'xhigh' | 'max'

/** Drift gate over {@link CatalogThinkingLevel}. */
const THINKING_LEVEL_GATE: Record<CatalogThinkingLevel, true> = {
  off: true,
  minimal: true,
  low: true,
  medium: true,
  high: true,
  xhigh: true,
  max: true,
}

/** All thinking levels the catalog may declare. */
export const CATALOG_THINKING_LEVELS = Object.keys(THINKING_LEVEL_GATE) as readonly CatalogThinkingLevel[]

/** Reasoning dispatch wire formats. */
export type CatalogThinkingFormat =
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

/** Drift gate over {@link CatalogThinkingFormat}. */
const THINKING_FORMAT_GATE: Record<CatalogThinkingFormat, true> = {
  'openai': true,
  'deepseek': true,
  'openrouter': true,
  'together': true,
  'baseten': true,
  'zai': true,
  'qwen': true,
  'chat-template': true,
  'qwen-chat-template': true,
  'string-thinking': true,
  'ant-ling': true,
}

/** All thinking formats. */
export const CATALOG_THINKING_FORMATS = Object.keys(THINKING_FORMAT_GATE) as readonly CatalogThinkingFormat[]

/** Output-cap field spellings. */
export type CatalogMaxTokensField = 'max_completion_tokens' | 'max_tokens'

/** Drift gate over {@link CatalogMaxTokensField}. */
const MAX_TOKENS_FIELD_GATE: Record<CatalogMaxTokensField, true> = {
  max_completion_tokens: true,
  max_tokens: true,
}

/** All maxTokens field spellings. */
export const CATALOG_MAX_TOKENS_FIELDS = Object.keys(MAX_TOKENS_FIELD_GATE) as readonly CatalogMaxTokensField[]

/** Prompt-cache marker conventions. */
export type CatalogCacheControlFormat = 'anthropic'

/** Drift gate over {@link CatalogCacheControlFormat}. */
const CACHE_CONTROL_FORMAT_GATE: Record<CatalogCacheControlFormat, true> = {
  anthropic: true,
}

/** All cache-control formats. */
export const CATALOG_CACHE_CONTROL_FORMATS = Object.keys(CACHE_CONTROL_FORMAT_GATE) as readonly CatalogCacheControlFormat[]

/** Request-state placeholders for chat-template kwargs. */
export type CatalogChatTemplateVar = 'thinking.enabled' | 'thinking.effort'

/** Drift gate over {@link CatalogChatTemplateVar}. */
const CHAT_TEMPLATE_VAR_GATE: Record<CatalogChatTemplateVar, true> = {
  'thinking.enabled': true,
  'thinking.effort': true,
}

/** All chat-template vars. */
export const CATALOG_CHAT_TEMPLATE_VARS = Object.keys(CHAT_TEMPLATE_VAR_GATE) as readonly CatalogChatTemplateVar[]

/** Known wire protocols catalog may declare. */
export type CatalogApi =
  | 'openai-completions'
  | 'openai-responses'
  | 'anthropic-messages'
  | 'azure-openai-responses'
  | 'openai-codex-responses'
  | 'bedrock-converse-stream'
  | 'google-generative-ai'
  | 'google-vertex'
  | 'mistral-conversations'
  | string

/** Cost metadata for one model. */
export interface CatalogModelCost {
  readonly input: number
  readonly output: number
  readonly cacheRead: number
  readonly cacheWrite: number
}

/** Reasoning level → wire spelling dispatch. */
export type CatalogThinkingLevelMap = Partial<Record<CatalogThinkingLevel, string | null>>

/** Compat switches for openai-completions. */
export interface CatalogOpenAICompletionsCompat {
  readonly supportsStore?: boolean
  readonly supportsDeveloperRole?: boolean
  readonly supportsReasoningEffort?: boolean
  readonly supportsUsageInStreaming?: boolean
  readonly supportsFinishReason?: boolean
  readonly maxTokensField?: CatalogMaxTokensField
  readonly requiresToolResultName?: boolean
  readonly requiresAssistantAfterToolResult?: boolean
  readonly requiresThinkingAsText?: boolean
  readonly requiresReasoningContentOnAssistantMessages?: boolean
  readonly thinkingFormat?: CatalogThinkingFormat
  readonly chatTemplateKwargs?: Readonly<Record<string, unknown>>
  readonly chatTemplateArgs?: Readonly<Record<string, unknown>>
  readonly supportsThinkingTokenBudget?: boolean
  readonly supportsStrictMode?: boolean
  readonly cacheControlFormat?: CatalogCacheControlFormat
  readonly supportsLongCacheRetention?: boolean
}

/** Compat switches for openai-responses family. */
export interface CatalogOpenAIResponsesCompat {
  readonly supportsDeveloperRole?: boolean
  readonly supportsStrictMode?: boolean
  readonly supportsLongCacheRetention?: boolean
}

/** Compat switches for anthropic-messages. */
export interface CatalogAnthropicMessagesCompat {
  readonly supportsEagerToolInputStreaming?: boolean
  readonly supportsLongCacheRetention?: boolean
  readonly supportsCacheControlOnTools?: boolean
  readonly supportsTemperature?: boolean
  readonly forceAdaptiveThinking?: boolean
  readonly allowEmptySignature?: boolean
  readonly supportsStrictTools?: boolean
}

/** Compat switches for bedrock-converse-stream. */
export interface CatalogBedrockCompat {
  readonly supportsStrictMode?: boolean
}

/** Union of protocol compat blocks. */
export type CatalogCompat =
  | CatalogOpenAICompletionsCompat
  | CatalogOpenAIResponsesCompat
  | CatalogAnthropicMessagesCompat
  | CatalogBedrockCompat

/** One catalog model. */
export interface CatalogModel {
  /** Model id sent to provider. */
  readonly id: string
  /** Display name for selectors. */
  readonly name: string
  /** Wire protocol. */
  readonly api: CatalogApi
  /** Provider id owning this model. */
  readonly provider: string
  /** Endpoint base URL. */
  readonly baseUrl: string
  /** Whether model supports reasoning. */
  readonly reasoning: boolean
  /** Accepted modalities. */
  readonly input: readonly CatalogModality[]
  /** Cost metadata. */
  readonly cost: CatalogModelCost
  /** Maximum combined context window. */
  readonly contextWindow: number
  /** Maximum output tokens capability. */
  readonly maxTokens: number
  /** Reasoning level → wire spelling. */
  readonly thinkingLevelMap?: CatalogThinkingLevelMap
  /** Wire-compatibility switches. */
  readonly compat?: CatalogCompat
  /** Provider-specific headers. */
  readonly headers?: Readonly<Record<string, string>>
}

/** Auth declaration for one provider. */
export interface CatalogProviderAuth {
  /**
   * API-key env var names this provider reads, in resolution order. Empty when
   * provider authenticates only via OAuth or ambient discovery.
   */
  readonly apiKeyEnv?: readonly string[]
  /** Whether provider supports OAuth grant flow. */
  readonly oauth?: boolean
  /** Whether provider supports interactive API-key login prompt. */
  readonly apiKeyLogin?: boolean
  /** Human-readable auth label for UI. */
  readonly label?: string
}

/** Provider catalog entry. */
export interface CatalogProvider {
  /** Provider id, product-named (D-V03 audited). */
  readonly id: string
  /** Display name for selectors. */
  readonly displayName: string
  /** Wire protocols this provider serves, stable order. */
  readonly protocols: readonly CatalogApi[]
  /** Endpoint addresses by protocol, when provider has a single baseUrl it is reused. */
  readonly baseUrls: Readonly<Record<string, string>>
  /** Auth declaration (D-V04). */
  readonly auth: CatalogProviderAuth
  /** Whether provider is hand-declared gateway (true) or catalog-known. */
  readonly declared?: boolean
}

/** Provenance stamp for one vendored provider file (D-V02). */
export interface CatalogProvenance {
  /** Upstream source package or registry. */
  readonly source: string
  /** Upstream version. */
  readonly version: string
  /** Original provider id before rename, when renamed. */
  readonly originalId?: string
  /** Sync timestamp ISO string. */
  readonly syncedAt: string
  /** Content hash of source data. */
  readonly hash: string
}

/** One vendored provider file on disk. */
export interface CatalogProviderFile {
  /** Provider descriptor. */
  readonly provider: CatalogProvider
  /** Models grouped by api, keyed by model id. */
  readonly models: Readonly<Record<string, Readonly<Record<string, CatalogModel>>>>
  /** Provenance stamp. */
  readonly provenance: CatalogProvenance
}
