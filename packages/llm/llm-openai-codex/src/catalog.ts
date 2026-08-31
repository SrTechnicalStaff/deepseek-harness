/**
 * OpenAI Codex model catalog, vendored from the MIT-licensed
 * `@earendil-works/pi-ai` `dist/providers/data/openai-codex.json` (provider id
 * `openai-codex`, API `openai-codex-responses`) so the harness owns the data
 * that describes the ChatGPT backend it talks to. Field meanings follow the
 * upstream catalog: `contextWindow` is the combined request/response capacity,
 * `maxTokens` the model's output capability, `thinkingLevelMap` the wire
 * spellings for selectable reasoning levels. See THIRD_PARTY_NOTICES for the
 * vendored upstream identity.
 */
const CATALOG = [
  {
    id: 'gpt-5.3-codex-spark',
    name: 'GPT-5.3 Codex Spark',
    contextWindow: 128000,
    maxTokens: 128000,
    input: ['text'],
    reasoningMap: { minimal: 'low', xhigh: 'xhigh' },
  },
  {
    id: 'gpt-5.4',
    name: 'GPT-5.4',
    contextWindow: 272000,
    maxTokens: 128000,
    input: ['text', 'image'],
    reasoningMap: { minimal: 'low', xhigh: 'xhigh' },
  },
  {
    id: 'gpt-5.4-mini',
    name: 'GPT-5.4 mini',
    contextWindow: 272000,
    maxTokens: 128000,
    input: ['text', 'image'],
    reasoningMap: { minimal: 'low', xhigh: 'xhigh' },
  },
  {
    id: 'gpt-5.5',
    name: 'GPT-5.5',
    contextWindow: 272000,
    maxTokens: 128000,
    input: ['text', 'image'],
    reasoningMap: { minimal: 'low', xhigh: 'xhigh' },
  },
  {
    id: 'gpt-5.6-luna',
    name: 'GPT-5.6 Luna',
    contextWindow: 272000,
    maxTokens: 128000,
    input: ['text', 'image'],
    reasoningMap: { minimal: 'low', xhigh: 'xhigh', max: 'max' },
  },
  {
    id: 'gpt-5.6-sol',
    name: 'GPT-5.6 Sol',
    contextWindow: 272000,
    maxTokens: 128000,
    input: ['text', 'image'],
    reasoningMap: { minimal: 'low', xhigh: 'xhigh', max: 'max' },
  },
  {
    id: 'gpt-5.6-terra',
    name: 'GPT-5.6 Terra',
    contextWindow: 272000,
    maxTokens: 128000,
    input: ['text', 'image'],
    reasoningMap: { minimal: 'low', xhigh: 'xhigh', max: 'max' },
  },
] as const

/** One vendored catalog entry. */
export interface CodexCatalogModel {
  /** Model id sent to the ChatGPT backend and accepted by {@link GenerateOptions.model}. */
  readonly id: string
  /** Display name for selectors. */
  readonly name: string
  /** Maximum combined request and response context in tokens. */
  readonly contextWindow: number
  /** The model's output capability. */
  readonly maxTokens: number
  /** Accepted request modalities. */
  readonly input: readonly ('text' | 'image')[]
  /** Reasoning level → wire spelling dispatch. */
  readonly reasoningMap: Readonly<Record<string, string>>
}

/** Every model this adapter advertises, in catalog order. */
export const CODEX_CATALOG: readonly CodexCatalogModel[] = CATALOG

/** The model catalog by id. */
export const CODEX_CATALOG_BY_ID: ReadonlyMap<string, CodexCatalogModel> = new Map(
  CATALOG.map(model => [model.id, model]),
)
