/**
 * The native ChatGPT OAuth grant store, over the harness credential seam.
 *
 * The stored record is a `grant` payload owned by this plugin: the harness
 * seam treats grant payloads as opaque JSON exactly so the plugin keeps owning
 * its token format. A refresh rotates the grant inside `credentials.modifyRecord`
 * on purpose — the credential provider already holds the cross-process document
 * lock across the call, which is what makes a network round trip inside the
 * mutation atomic against every other writer.
 */

import type { Context } from '@deepseek-ai/cordis'
import { credentialKey } from '@deepseek-ai/dsh-credentials'
import type { CredentialKey, CredentialProvider, CredentialRecord } from '@deepseek-ai/dsh-credentials'
import { LlmError } from '@deepseek-ai/dsh-llm'

/** The record scope this adapter family owns. */
export const RECORD_SCOPE = 'llm-openai-codex'

/** The one credential record this adapter authenticates through. */
export const CODEX_RECORD_KEY: CredentialKey = credentialKey(RECORD_SCOPE, 'openai-codex')

/**
 * One ChatGPT OAuth grant as this plugin stores it. `expiresAt` is the epoch
 * millisecond deadline of the access token; the refresh half rotates the whole
 * payload through `modifyRecord`.
 */
export interface CodexOAuthGrant {
  /** The bearer token authenticating chatgpt.com requests. */
  readonly accessToken: string
  /** The token exchanged for a fresh grant when the access token nears expiry. */
  readonly refreshToken: string
  /** Epoch milliseconds at which the access token expires. */
  readonly expiresAt: number
  /** Epoch milliseconds at which this grant was issued. */
  readonly issuedAt: number
}

/** Refresh one grant through the provider's token endpoint. */
export interface GrantRefresher {
  /**
   * @param refreshToken - the stored refresh token.
   * @returns the next grant, or undefined when the provider refuses the refresh.
   */
  (refreshToken: string): Promise<CodexOAuthGrant | undefined>
}

/** The credential seam, or the failure naming what is missing. */
function provider(ctx: Context): CredentialProvider {
  const credentials = ctx.get('credentials')
  if (credentials === undefined) {
    throw new LlmError(
      'llm-openai-codex: this composition mounts no credentials service, so there is nowhere to store the'
      + ' sign-in grant; mount one (dsh-credentials-local) to sign in',
      'NO_CREDENTIAL_STORE',
    )
  }
  return credentials
}

/**
 * The access token to send on the next request: the stored grant when fresh,
 * otherwise one rotated through {@link GrantRefresher} inside the seam's own
 * locked mutation. Refresh happens at most once per read; a grant the provider
 * refuses to refresh resolves `undefined` and the request fails with the
 * caller's `MISSING_CREDENTIAL`.
 * @param ctx - host context carrying `ctx.credentials`.
 * @param refresh - provider token refresh.
 * @param skewSeconds - refresh headroom before the nominal expiry (default 60s).
 * @returns the bearer token, or undefined when no grant exists or refresh failed.
 */
export async function resolveAccessToken(
  ctx: Context,
  refresh: GrantRefresher,
  skewSeconds = 60,
): Promise<string | undefined> {
  const credentials = ctx.get('credentials')
  if (credentials === undefined) return undefined
  const record = await credentials.readRecord(CODEX_RECORD_KEY)
  const grant = record !== undefined && record.kind === 'grant'
    ? record.payload as CodexOAuthGrant
    : undefined
  if (grant === undefined) return undefined
  if (Date.now() + skewSeconds * 1000 < grant.expiresAt) return grant.accessToken
  // The refresh runs in the mutation so the grant swap is atomic under the
  // document lock; a concurrent refresher sees the winner's rotated payload
  // and reads it fresh on its next attempt.
  let refused = { value: false }
  const rotated = await credentials.modifyRecord(CODEX_RECORD_KEY, async (current) => {
    // The two guards below resolve races the seam's document lock
    // serializes — a concurrent writer removes or rotates the record between
    // the initial read and the locked mutation. The in-memory test double
    // never serializes writers, so no harness test can provoke them.
    /* v8 ignore start -- vanished/rotated-record races are locked-seam artifacts */
    const fresh = current !== undefined && current.kind === 'grant'
      ? current.payload as CodexOAuthGrant
      : undefined
    if (fresh === undefined) return undefined
    if (Date.now() + skewSeconds * 1000 < fresh.expiresAt) return current
    /* v8 ignore stop */
    const next = await refresh(fresh.refreshToken)
    if (next === undefined) {
      // The provider refused the stored refresh token; the record stays for
      // diagnostics, but an expired token must not be sent on the wire.
      refused = { value: true }
      return current
    }
    return grantRecord(next)
  })
  if (refused.value) return undefined
  /* v8 ignore next 1 -- a vanished or foreign mutation result is the same locked-seam race */
  if (rotated === undefined || rotated.kind !== 'grant') return undefined
  return (rotated.payload as CodexOAuthGrant).accessToken
}

/** Wrap one grant as a record the seam stores. */
export function grantRecord(grant: CodexOAuthGrant): CredentialRecord {
  return { kind: 'grant', payload: JSON.parse(JSON.stringify(grant)) as unknown }
}

/**
 * Commit one freshly obtained grant.
 * @param ctx - host context carrying `ctx.credentials`.
 * @param grant - the grant a login produced.
 */
export async function storeGrant(ctx: Context, grant: CodexOAuthGrant): Promise<void> {
  await provider(ctx).modifyRecord(CODEX_RECORD_KEY, () => Promise.resolve(grantRecord(grant)))
}

/**
 * Whether a stored grant currently exists.
 * @param ctx - host context carrying `ctx.credentials`.
 */
export async function hasGrant(ctx: Context): Promise<boolean> {
  const credentials = ctx.get('credentials')
  if (credentials === undefined) return false
  const record = await credentials.readRecord(CODEX_RECORD_KEY)
  return record?.kind === 'grant'
}

/**
 * Forget the stored grant locally.
 * @param ctx - host context carrying `ctx.credentials`.
 */
export async function deleteGrant(ctx: Context): Promise<void> {
  await provider(ctx).deleteRecord(CODEX_RECORD_KEY)
}
