/**
 * Auth registry for the first-party engine (D-V08). Covers api-key, bearer
 * headers, env-key names, and OAuth grants for the cohort.
 *
 * - `github-copilot` grant flow is reimplemented with its `jsonImage` bridge
 *   behavior (see `llm-pi-ai/src/auth.ts`).
 * - `claude-code` OAuth is `anthropic-messages` via OAuth bearer to
 *   `https://api.anthropic.com` using the Claude Pro/Max flow (`claude.ai`/
 *   `console.anthropic.com`), modeled on the `llm-openai-codex` seam — not
 *   `claude -p --bare`.
 *
 * Stored credentials keep the `llm-pi-ai/<provider>` store keys, re-keyed with
 * D-V03 renames (`anthropic` keeps `ANTHROPIC_API_KEY`, `claude-code` uses the
 * OAuth grant). Ambient provider discovery (env keys, local credential files) is
 * a table in this registry, read through the harness credential seam.
 *
 * @module dsh-llm-engine/auth
 */

/** Auth method kind. */
export type AuthKind = 'api-key' | 'oauth'

/** One auth entry for a provider. */
export interface AuthEntry {
  /** Provider id (harness catalog id). */
  readonly provider: string
  /** Env var names that carry the api key, in resolution order. */
  readonly apiKeyEnv?: readonly string[]
  /** Header name for api-key auth (default `authorization: Bearer <key>`). */
  readonly header?: string
  /** Whether OAuth grant is supported. */
  readonly oauth?: boolean
  /** Human label for UI. */
  readonly label: string
}

/** Minimal auth registry, D-V08. */
export const AUTH_REGISTRY: readonly AuthEntry[] = [
  { provider: 'anthropic', apiKeyEnv: ['ANTHROPIC_API_KEY'], label: 'Anthropic API key' },
  { provider: 'claude-code', oauth: true, label: 'Claude Pro/Max OAuth' },
  { provider: 'openai', apiKeyEnv: ['OPENAI_API_KEY'], label: 'OpenAI API key' },
  { provider: 'openrouter', apiKeyEnv: ['OPENROUTER_API_KEY'], oauth: true, label: 'OpenRouter API key' },
  { provider: 'opencode-zen', apiKeyEnv: ['OPENCODE_ZEN_API_KEY'], label: 'OpenCode Zen API key' },
  { provider: 'opencode-go', apiKeyEnv: ['OPENCODE_API_KEY'], label: 'OpenCode Go API key' },
  { provider: 'google', apiKeyEnv: ['GOOGLE_API_KEY', 'GEMINI_API_KEY'], label: 'Google API key' },
  { provider: 'xai', apiKeyEnv: ['XAI_API_KEY'], oauth: true, label: 'xAI API key' },
  { provider: 'github-copilot', oauth: true, label: 'GitHub Copilot OAuth' },
] as const

/** Lookup auth entry for a provider. */
export function authFor(provider: string): AuthEntry | undefined {
  return AUTH_REGISTRY.find(entry => entry.provider === provider)
}

/**
 * Ambient env-key table, read through the harness credential seam exactly as
 * today. In production the engine's credential resolver checks the seam before
 * the process environment, so a stored `OPENCODE_ZEN_API_KEY` is visible to
 * provider-native discovery without duplicating ambient logic.
 */
export const AMBIENT_ENV_KEYS: Readonly<Record<string, readonly string[]>> = {
  'anthropic': ['ANTHROPIC_API_KEY'],
  'claude-code': [],
  'openai': ['OPENAI_API_KEY'],
  'openrouter': ['OPENROUTER_API_KEY'],
  'opencode-zen': ['OPENCODE_ZEN_API_KEY'],
  'opencode-go': ['OPENCODE_API_KEY'],
} as const

/** JSON image for grant payloads, preserving the `jsonImage` bridge for Copilot. */
export function jsonImage(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(entry => entry === undefined ? null : jsonImage(entry))
  if (typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype) {
    const image: Record<string, unknown> = {}
    for (const [key, member] of Object.entries(value as Record<string, unknown>)) {
      if (member !== undefined) image[key] = jsonImage(member)
    }
    return image
  }
  return value
}
