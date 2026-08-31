/**
 * First-party LLM catalog: provider identity and model truth owned by the
 * harness, vendored from MIT-licensed upstream (models.dev-format) and
 * provenance-stamped. Replaces pi-ai's catalog as the source of truth for
 * provider ids, display names, endpoints, models, modalities, reasoning
 * metadata, and auth declarations.
 *
 * Decisions D-V01, D-V02, D-V05: the catalog is a vendored snapshot refreshed
 * by a script, drift-gated against harness-owned enums, and provenance-checked
 * in CI. Every reader — catalog, discovery, directory — consumes this package.
 *
 * @module dsh-llm-catalog
 */

export type {
  CatalogApi,
  CatalogAnthropicMessagesCompat,
  CatalogBedrockCompat,
  CatalogCacheControlFormat,
  CatalogChatTemplateVar,
  CatalogMaxTokensField,
  CatalogModality,
  CatalogModel,
  CatalogModelCost,
  CatalogOpenAICompletionsCompat,
  CatalogOpenAIResponsesCompat,
  CatalogCompat,
  CatalogProvider,
  CatalogProviderAuth,
  CatalogProviderFile,
  CatalogProvenance,
  CatalogThinkingFormat,
  CatalogThinkingLevel,
  CatalogThinkingLevelMap,
} from './types.ts'

export {
  CATALOG_CACHE_CONTROL_FORMATS,
  CATALOG_CHAT_TEMPLATE_VARS,
  CATALOG_MAX_TOKENS_FIELDS,
  CATALOG_MODALITIES,
  CATALOG_THINKING_FORMATS,
  CATALOG_THINKING_LEVELS,
} from './types.ts'

import type { CatalogModel, CatalogProvider, CatalogProviderFile } from './types.ts'

// Generated provider registry. The sync script writes this file from vendored
// JSON, keeping the runtime importable in both Node and the WebWorker (D-V12).
// For the baseline, the catalog is inlined via JSON imports to avoid a build
// step before S01 lands — the generator will replace this table with the
// syndicated data set.

import anthropicData from '../data/anthropic.json' with { type: 'json' }
import claudeCodeData from '../data/claude-code.json' with { type: 'json' }
import openaiData from '../data/openai.json' with { type: 'json' }
import openrouterData from '../data/openrouter.json' with { type: 'json' }
import opencodeZenData from '../data/opencode-zen.json' with { type: 'json' }
import opencodeGoData from '../data/opencode-go.json' with { type: 'json' }
import googleData from '../data/google.json' with { type: 'json' }
import xaiData from '../data/xai.json' with { type: 'json' }
import mistralData from '../data/mistral.json' with { type: 'json' }
import groqData from '../data/groq.json' with { type: 'json' }
import fireworksData from '../data/fireworks.json' with { type: 'json' }
import togetherData from '../data/together.json' with { type: 'json' }
import huggingfaceData from '../data/huggingface.json' with { type: 'json' }
import nvidiaData from '../data/nvidia.json' with { type: 'json' }
import cerebrasData from '../data/cerebras.json' with { type: 'json' }
import basetenData from '../data/baseten.json' with { type: 'json' }
import zaiData from '../data/zai.json' with { type: 'json' }
import moonshotaiData from '../data/moonshotai.json' with { type: 'json' }
import moonshotaiCnData from '../data/moonshotai-cn.json' with { type: 'json' }
import minimaxData from '../data/minimax.json' with { type: 'json' }
import minimaxCnData from '../data/minimax-cn.json' with { type: 'json' }
import kimiCodingData from '../data/kimi-coding.json' with { type: 'json' }
import xiaomiData from '../data/xiaomi.json' with { type: 'json' }
import antLingData from '../data/ant-ling.json' with { type: 'json' }
import githubCopilotData from '../data/github-copilot.json' with { type: 'json' }
import cloudflareAiGatewayData from '../data/cloudflare-ai-gateway.json' with { type: 'json' }
import cloudflareWorkersAiData from '../data/cloudflare-workers-ai.json' with { type: 'json' }
import vercelAiGatewayData from '../data/vercel-ai-gateway.json' with { type: 'json' }
import azureOpenaiResponsesData from '../data/azure-openai-responses.json' with { type: 'json' }
import amazonBedrockData from '../data/amazon-bedrock.json' with { type: 'json' }
import googleVertexData from '../data/google-vertex.json' with { type: 'json' }
import qwenData from '../data/qwen.json' with { type: 'json' }
import qwenCnData from '../data/qwen-cn.json' with { type: 'json' }
import qwenIndividualData from '../data/qwen-individual.json' with { type: 'json' }
import xiaomiAmsData from '../data/xiaomi-ams.json' with { type: 'json' }
import xiaomiCnData from '../data/xiaomi-cn.json' with { type: 'json' }
import xiaomiSgpData from '../data/xiaomi-sgp.json' with { type: 'json' }
import zaiCodingCnData from '../data/zai-coding-cn.json' with { type: 'json' }
import openaiCodexData from '../data/openai-codex.json' with { type: 'json' }

const PROVIDER_FILES: readonly CatalogProviderFile[] = [
  anthropicData as unknown as CatalogProviderFile,
  claudeCodeData as unknown as CatalogProviderFile,
  openaiData as unknown as CatalogProviderFile,
  openaiCodexData as unknown as CatalogProviderFile,
  openrouterData as unknown as CatalogProviderFile,
  opencodeZenData as unknown as CatalogProviderFile,
  opencodeGoData as unknown as CatalogProviderFile,
  googleData as unknown as CatalogProviderFile,
  xaiData as unknown as CatalogProviderFile,
  mistralData as unknown as CatalogProviderFile,
  groqData as unknown as CatalogProviderFile,
  fireworksData as unknown as CatalogProviderFile,
  togetherData as unknown as CatalogProviderFile,
  huggingfaceData as unknown as CatalogProviderFile,
  nvidiaData as unknown as CatalogProviderFile,
  cerebrasData as unknown as CatalogProviderFile,
  basetenData as unknown as CatalogProviderFile,
  zaiData as unknown as CatalogProviderFile,
  moonshotaiData as unknown as CatalogProviderFile,
  moonshotaiCnData as unknown as CatalogProviderFile,
  minimaxData as unknown as CatalogProviderFile,
  minimaxCnData as unknown as CatalogProviderFile,
  kimiCodingData as unknown as CatalogProviderFile,
  xiaomiData as unknown as CatalogProviderFile,
  antLingData as unknown as CatalogProviderFile,
  githubCopilotData as unknown as CatalogProviderFile,
  cloudflareAiGatewayData as unknown as CatalogProviderFile,
  cloudflareWorkersAiData as unknown as CatalogProviderFile,
  vercelAiGatewayData as unknown as CatalogProviderFile,
  azureOpenaiResponsesData as unknown as CatalogProviderFile,
  amazonBedrockData as unknown as CatalogProviderFile,
  googleVertexData as unknown as CatalogProviderFile,
  qwenData as unknown as CatalogProviderFile,
  qwenCnData as unknown as CatalogProviderFile,
  qwenIndividualData as unknown as CatalogProviderFile,
  xiaomiAmsData as unknown as CatalogProviderFile,
  xiaomiCnData as unknown as CatalogProviderFile,
  xiaomiSgpData as unknown as CatalogProviderFile,
  zaiCodingCnData as unknown as CatalogProviderFile,
]

let providerIndex: Map<string, CatalogProvider> | undefined
let modelIndex: Map<string, Map<string, CatalogModel>> | undefined

function ensureIndexes(): void {
  if (providerIndex !== undefined && modelIndex !== undefined) return
  providerIndex = new Map()
  modelIndex = new Map()
  for (const file of PROVIDER_FILES) {
    const provider = file.provider
    providerIndex.set(provider.id, provider)
    const byId = new Map<string, CatalogModel>()
    for (const apiModels of Object.values(file.models)) {
      for (const model of Object.values(apiModels as Record<string, CatalogModel>)) {
        byId.set(model.id, model)
      }
    }
    modelIndex.set(provider.id, byId)
  }
}

/**
 * Every provider id the catalog ships, in catalog order (D-V01).
 * @returns provider ids.
 */
export function catalogProviderIds(): readonly string[] {
  ensureIndexes()
  return [...providerIndex!.keys()]
}

/**
 * Provider descriptor for one route, when the catalog ships one.
 * @param provider - provider route key.
 * @returns provider descriptor or undefined.
 */
export function catalogProvider(provider: string): CatalogProvider | undefined {
  ensureIndexes()
  return providerIndex!.get(provider)
}

/**
 * All providers shipped by the catalog.
 * @returns providers by id.
 */
export function catalogProviders(): ReadonlyMap<string, CatalogProvider> {
  ensureIndexes()
  return providerIndex!
}

/**
 * Models for one provider, indexed by model id.
 * @param provider - provider route key.
 * @returns models by id; empty when provider not shipped.
 */
export function catalogModels(provider: string): ReadonlyMap<string, CatalogModel> {
  ensureIndexes()
  return modelIndex!.get(provider) ?? new Map()
}

/**
 * Models grouped by API for one provider (for wire-protocol-aware consumers).
 * @param provider - provider route key.
 * @returns api → (model id → model); empty when provider not shipped.
 */
export function catalogModelsByApi(provider: string): Readonly<Record<string, Readonly<Record<string, CatalogModel>>>> {
  const file = PROVIDER_FILES.find(entry => entry.provider.id === provider)
  return (file?.models ?? {}) as Readonly<Record<string, Readonly<Record<string, CatalogModel>>>>
}

/**
 * Provider file including provenance, when catalog ships one.
 * @param provider - provider route key.
 * @returns file or undefined.
 */
export function catalogProviderFile(provider: string): CatalogProviderFile | undefined {
  return PROVIDER_FILES.find(entry => entry.provider.id === provider) as CatalogProviderFile | undefined
}

/**
 * Whether a provider id is a retired (renamed) id that must fail loud (D-V03, D-V14).
 * @param provider - provider id to check.
 * @returns retired entry with replacement, or undefined.
 */
export function retiredProvider(provider: string): { replacement: string } | undefined {
  return RETIRED_PROVIDERS[provider]
}

/**
 * Retired provider ids mapped to their replacement (D-V03 audit). No aliases —
 * a settings section naming a retired id fails at write/load with the
 * replacement named.
 */
const RETIRED_PROVIDERS: Readonly<Record<string, { replacement: string }>> = {
  // D-V03: opencode (zen subscription tier) → opencode-zen
  'opencode': { replacement: 'opencode-zen' },
  // D-V03: aggregate deepseek → deepseek-official route (native adapter)
  'deepseek': { replacement: 'deepseek-official' },
  // Legacy aliased token-plan family → product-named ids (kept for loud failure;
  // the catalog ships the new ids; old spellings are retired without aliasing)
  'qwen-token-plan': { replacement: 'qwen' },
  'qwen-token-plan-cn': { replacement: 'qwen-cn' },
  'qwen-token-plan-individual': { replacement: 'qwen-individual' },
  'xiaomi-token-plan-ams': { replacement: 'xiaomi-ams' },
  'xiaomi-token-plan-cn': { replacement: 'xiaomi-cn' },
  'xiaomi-token-plan-sgp': { replacement: 'xiaomi-sgp' },
}

/** All retired provider ids. */
export const RETIRED_PROVIDER_IDS = Object.keys(RETIRED_PROVIDERS) as readonly string[]
