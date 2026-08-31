/**
 * Register the native OpenAI Codex adapter for the `openai-codex` provider route
 * on `ctx.llm` — the harness-owned path into the ChatGPT subscription backend,
 * independent of any third-party provider library. Connection facts and the
 * OAuth grant resolve per request through the harness settings and credential
 * seams; the sign-in itself is a native ChatGPT device-code flow surfaced
 * through the authorization seam, so the same browser sign-in surface that
 * serves other providers serves this one.
 * @module @deepseek-ai/dsh-llm-openai-codex
 */

import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import { resolveImageAttachmentAccess, resolveRetryPolicy, RetryPolicySchema } from '@deepseek-ai/dsh-llm'
import type { RetryPolicyConfig } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-authorization'
import { installSettingsSection, settingsNamespace } from '@deepseek-ai/dsh-settings'
import { CodexAdapter } from './adapter.ts'
import type { CodexConnectionOptions } from './adapter.ts'
import { loginDeviceFlow, refreshGrant } from './oauth.ts'
import { CODEX_RECORD_KEY, resolveAccessToken, storeGrant } from './store.ts'

export type { CodexCatalogModel } from './catalog.ts'
export { CODEX_CATALOG, CODEX_CATALOG_BY_ID } from './catalog.ts'
export { CodexAdapter } from './adapter.ts'
export type { CodexAdapterConfig, CodexConnectionOptions } from './adapter.ts'
export { accountIdOf } from './account.ts'
export {
  AUTH_BASE_URL,
  CLIENT_ID,
  DEVICE_CODE_TIMEOUT_SECONDS,
  DEVICE_REDIRECT_URI,
  DEVICE_TOKEN_URL,
  DEVICE_USER_CODE_URL,
  DEVICE_VERIFICATION_URI,
  TOKEN_URL,
  deviceNotice,
  loginDeviceFlow,
  pollDeviceAuthorization,
  refreshGrant,
  startDeviceAuthorization,
} from './oauth.ts'
export type {
  CodexDeviceAuthorization,
  CodexDeviceCode,
  DevicePollOutcome,
} from './oauth.ts'
export {
  CODEX_RECORD_KEY,
  RECORD_SCOPE,
  deleteGrant,
  grantRecord,
  hasGrant,
  resolveAccessToken,
  storeGrant,
} from './store.ts'
export type { CodexOAuthGrant, GrantRefresher } from './store.ts'
export {
  DEFAULT_CODEX_BASE_URL,
  MAX_REQUEST_IMAGE_BYTES,
  REQUEST_IMAGE_POLICY,
  applyImageBounds,
  codexResponsesUrl,
  streamCodex,
} from './wire.ts'
export type { CodexWireConnection } from './wire.ts'

export const name = 'llm-openai-codex'
export const inject = ['llm']

const NS = settingsNamespace('llm-openai-codex')

/** The single provider route this plugin owns. */
export const PROVIDER = 'openai-codex'

/** Plugin config, also the `llm-openai-codex` settings-section shape. */
export interface Config {
  /** Provider-owned retry policy executed by `dsh-llm-retry`; defaults to normal mode. */
  retryPolicy?: RetryPolicyConfig
  /** Positive context capacity when the selected model has no exact value (catalog default 272,000). */
  defaultContextWindow?: number
  /** Maximum output tokens when the selected model has no exact value (catalog default 128,000). */
  defaultMaxTokens?: number
}

/** The same-named settings-section schema. */
export const Config: z<Config> = z.object({
  retryPolicy: RetryPolicySchema,
  defaultContextWindow: z.number().step(1).min(1),
  defaultMaxTokens: z.number().step(1).min(1),
})

export function apply(ctx: Context, config: Config = {}): void {
  let current: () => Config = () => config
  let lastRaw: Config | undefined
  let lastGood: CodexConnectionOptions | undefined
  const options = (): CodexConnectionOptions => {
    const raw = current()
    if (raw === lastRaw && lastGood !== undefined) return lastGood
    const defaultContextWindow = raw.defaultContextWindow ?? 272_000
    const defaultMaxTokens = raw.defaultMaxTokens ?? 128_000
    if (!Number.isInteger(defaultContextWindow) || defaultContextWindow <= 0) {
      throw new Error('llm-openai-codex: defaultContextWindow must be a positive integer')
    }
    if (!Number.isInteger(defaultMaxTokens) || defaultMaxTokens <= 0) {
      throw new Error('llm-openai-codex: defaultMaxTokens must be a positive integer')
    }
    const next: CodexConnectionOptions = {
      defaultContextWindow,
      defaultMaxTokens,
      retryPolicy: resolveRetryPolicy(raw.retryPolicy, 'llm-openai-codex: retryPolicy'),
    }
    lastRaw = raw
    lastGood = next
    return next
  }
  options()

  const adapter = new CodexAdapter({
    options,
    resolveToken: () => resolveAccessToken(ctx, refreshGrant),
    resolveAttachments: () => ctx.get('attachments'),
    resolveImageAccess: (attachments, ref) => {
      const fs = ctx.get('fs') as { processPathFromHostPath(path: string): string | undefined } | undefined
      return resolveImageAttachmentAccess(attachments, hostPath => fs?.processPathFromHostPath(hostPath), ref)
    },
  })
  ctx.llm.registerConfigurableProviders([
    { provider: PROVIDER, displayName: 'OpenAI Codex', settingsNs: NS, settingsPath: [] },
  ])
  ctx.llm.registerAdapter([PROVIDER], adapter)

  // The native sign-in: one authorization flow for the codex credential
  // record, offered only when the seam is mounted (headless compositions
  // simply have no surface to sign in from). The flow commits the grant
  // through the store, which keeps the credential seam the single writer.
  ctx.inject(['authorization'], (authorized) => {
    const dispose = authorized.authorization.registerFlow({
      key: CODEX_RECORD_KEY,
      label: 'OpenAI Codex',
      methods: [{ id: 'oauth', label: 'Sign in with ChatGPT (subscription)' }],
      async run(session) {
        const grant = await loginDeviceFlow(session)
        await storeGrant(ctx, grant)
      },
    })
    return dispose
  })

  installSettingsSection(ctx, NS, Config, config, {
    setSource: (source) => { current = source },
    onChange: () => {},
  })
}
