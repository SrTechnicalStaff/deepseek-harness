/**
 * The native OpenAI Codex `LlmAdapter`: catalog-owned model metadata and the
 * streaming entry into the ChatGPT backend through {@link streamCodex}.
 *
 * @module dsh-llm-openai-codex/adapter
 */

import {
  LlmAdapter,
  LlmError,
  PreparedAdapterCall,
  ReasoningEffortId,
} from '@deepseek-ai/dsh-llm'
import type {
  GenerateOptions,
  ImageAttachmentAccess,
  LlmModelInfo,
  LlmProviderInfo,
  LlmResolvedModelInfo,
  ResolvedRetryPolicy,
  StreamChunk,
} from '@deepseek-ai/dsh-llm'
import type { AttachmentStore, ImageAttachmentRef } from '@deepseek-ai/dsh-attachment'
import { CODEX_CATALOG } from './catalog.ts'
import type { CodexCatalogModel } from './catalog.ts'
import { accountIdOf } from './account.ts'
import { streamCodex } from './wire.ts'

/** Connection facts resolved per request by the plugin. */
export interface CodexConnectionOptions {
  /** Context capacity for a model the catalog does not describe. */
  readonly defaultContextWindow: number
  /** Output capability for a model the catalog does not describe. */
  readonly defaultMaxTokens: number
  /** Provider-owned retry policy captured at registration. */
  readonly retryPolicy: ResolvedRetryPolicy
}

/** The adapter's per-request dependencies. */
export interface CodexAdapterConfig {
  /** Resolve the current connection facts. */
  readonly options: () => CodexConnectionOptions
  /** Resolve the stored OAuth access token; undefined means not signed in. */
  readonly resolveToken: () => Promise<string | undefined>
  /** Optional durable attachment store for request images. */
  readonly resolveAttachments?: () => AttachmentStore | undefined
  /** Resolve execution-world access for one attachment reference. */
  readonly resolveImageAccess?: (attachments: AttachmentStore, ref: ImageAttachmentRef) => ImageAttachmentAccess | undefined
}

/** Selectable reasoning levels: the catalog map keys, in escalation order. */
const EFFORT_ORDER = ['minimal', 'xhigh', 'max'] as const

/**
 * One catalog model's selectable reasoning efforts.
 * @param model - the catalog entry.
 * @returns effort ids in escalation order, mapped from the catalog's wire spellings.
 */
function effortsOf(model: CodexCatalogModel): readonly { id: ReasoningEffortId; name: string }[] {
  return EFFORT_ORDER
    .filter(level => model.reasoningMap[level] !== undefined)
    .map(level => ({ id: ReasoningEffortId(level), name: level }))
}

/** The model metadata this adapter advertises for one route. */
export function modelMetadataOf(provider: string, model: CodexCatalogModel): LlmResolvedModelInfo {
  const efforts = effortsOf(model)
  const base = {
    provider,
    id: model.id,
    name: model.name,
    inputModalities: model.input,
    context: { contextWindow: model.contextWindow },
    defaultMaxTokens: model.maxTokens,
  }
  if (efforts.length === 0) return base
  const top = efforts[efforts.length - 1] as { id: ReasoningEffortId; name: string }
  return {
    ...base,
    reasoning: {
      efforts,
      // The most capable level a model declares is the picker default;
      // an omitted effort keeps the provider's own default.
      defaultEffort: top.id,
    },
  }
}

/** The one live adapter instance serving every codex route. */
export class CodexAdapter extends LlmAdapter {
  /**
   * @param config - per-request dependency resolution.
   */
  constructor(private readonly config: CodexAdapterConfig) {
    super()
  }

  /** The route's display metadata. */
  override providerInfo(provider: string): LlmProviderInfo {
    return { id: provider, name: 'OpenAI Codex' }
  }

  /** The advisory model catalog, in catalog order. */
  override listModels(provider: string): Promise<readonly LlmModelInfo[]> {
    return Promise.resolve(CODEX_CATALOG.map(model => ({
      provider,
      id: model.id,
      name: model.name,
      inputModalities: model.input,
    })))
  }

  /** Exact model metadata from the catalog. */
  override resolveModel(provider: string, model: string, signal?: AbortSignal): Promise<LlmResolvedModelInfo> {
    void signal
    const entry = CODEX_CATALOG.find(candidate => candidate.id === model)
    if (entry !== undefined) return Promise.resolve(modelMetadataOf(provider, entry))
    return Promise.resolve({
      provider,
      id: model,
      name: model,
      context: { contextWindow: this.config.options().defaultContextWindow },
      defaultMaxTokens: this.config.options().defaultMaxTokens,
    })
  }

  /**
   * Bind model metadata and the one-generation dispatch: connection facts and
   * the access token freeze here so a settings or credential change mid-flight
   * cannot combine one generation's endpoint with another's token.
   */
  override async prepareCall(provider: string, model: string, signal?: AbortSignal): Promise<PreparedAdapterCall> {
    const resolved = await this.resolveModel(provider, model, signal)
    return {
      model: resolved,
      stream: options => this.streamWith(options, this.config.options()),
    }
  }

  /** Stream one request through the live connection facts. */
  override stream(options: GenerateOptions): AsyncIterable<StreamChunk> {
    return this.streamWith(options, this.config.options())
  }

  private async * streamWith(
    options: GenerateOptions,
    _connection: CodexConnectionOptions,
  ): AsyncGenerator<StreamChunk> {
    const accessToken = await this.config.resolveToken()
    if (accessToken === undefined) {
      throw new LlmError(
        'llm-openai-codex: no ChatGPT sign-in grant is stored; sign in through the provider card (Settings → Models) to use this provider',
        'MISSING_CREDENTIAL',
      )
    }
    const accountId = accountIdOf(accessToken)
    if (accountId === undefined) {
      throw new LlmError(
        'llm-openai-codex: the stored ChatGPT grant carries no account id; sign out and sign in again',
        'INVALID_CREDENTIAL',
      )
    }
    const attachments = this.config.resolveAttachments?.()
    const resolveAccess = attachments === undefined || this.config.resolveImageAccess === undefined
      ? undefined
      : (ref: ImageAttachmentRef) => this.config.resolveImageAccess?.(attachments, ref)
    yield* streamCodex(
      options,
      { accessToken, accountId },
      attachments,
      resolveAccess,
    )
  }

  /** The retry policy captured with the route. */
  override providerRetryPolicy(): ResolvedRetryPolicy | undefined {
    return this.config.options().retryPolicy
  }
}
