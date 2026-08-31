/**
 * Native ChatGPT (OpenAI Codex subscription) OAuth: the RFC 8628 device-code
 * flow against `auth.openai.com` and the token refresh, implemented by this
 * package and spoken through the harness authorization seam. The endpoints,
 * client id, and payload shapes below were verified against the MIT-licensed
 * `@earendil-works/pi-ai` `openai-codex` OAuth module, which this package
 * replaces rather than imports.
 *
 * @module dsh-llm-openai-codex/oauth
 */

import type { AuthorizationNotice, AuthorizationSession } from '@deepseek-ai/dsh-authorization'
import { CodexOAuthGrant } from './store.ts'

/** The ChatGPT OAuth client identifier. */
export const CLIENT_ID = 'app_EMoamEEZ73f0CkXaXp7hrann'

/** The authorization-server base. */
export const AUTH_BASE_URL = 'https://auth.openai.com'

/** Starts a device authorization. */
export const DEVICE_USER_CODE_URL = `${AUTH_BASE_URL}/api/accounts/deviceauth/usercode`

/** Polls a device authorization until the human approves it. */
export const DEVICE_TOKEN_URL = `${AUTH_BASE_URL}/api/accounts/deviceauth/token`

/** Exchanges a code (or refreshes a grant) for tokens. */
export const TOKEN_URL = `${AUTH_BASE_URL}/oauth/token`

/** The page the human opens to approve the device. */
export const DEVICE_VERIFICATION_URI = `${AUTH_BASE_URL}/codex/device`

/** The redirect the device flow exchanges its authorization code with. */
export const DEVICE_REDIRECT_URI = `${AUTH_BASE_URL}/deviceauth/callback`

/** How long a device authorization stays valid. */
export const DEVICE_CODE_TIMEOUT_SECONDS = 15 * 60

/** One started device authorization. */
export interface CodexDeviceAuthorization {
  readonly deviceAuthId: string
  readonly userCode: string
  /** Polling interval in seconds. */
  readonly intervalSeconds: number
}

/** Start a device authorization for the ChatGPT client. */
export async function startDeviceAuthorization(signal?: AbortSignal): Promise<CodexDeviceAuthorization> {
  const response = await fetch(DEVICE_USER_CODE_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_id: CLIENT_ID }),
    ...(signal === undefined ? {} : { signal }),
  })
  if (!response.ok) {
    throw new Error(
      `ChatGPT device code request failed with status ${String(response.status)}${await responseBody(response)}`,
    )
  }
  const json: unknown = await response.json()
  const device = json as {
    device_auth_id?: unknown
    user_code?: unknown
    interval?: unknown
  }
  const intervalSeconds = typeof device.interval === 'string'
    ? Number(device.interval.trim())
    : device.interval
  if (
    typeof device.device_auth_id !== 'string' || device.device_auth_id.length === 0
    || typeof device.user_code !== 'string' || device.user_code.length === 0
    || typeof intervalSeconds !== 'number' || !Number.isFinite(intervalSeconds) || intervalSeconds < 0
  ) {
    throw new Error(`Invalid ChatGPT device code response: ${JSON.stringify(json)}`)
  }
  return {
    deviceAuthId: device.device_auth_id,
    userCode: device.user_code,
    intervalSeconds,
  }
}

/** The notice a started device authorization surfaces to the human. */
export function deviceNotice(device: CodexDeviceAuthorization): AuthorizationNotice {
  return {
    message: 'Enter this code on the verification page to finish signing in.',
    url: DEVICE_VERIFICATION_URI,
    code: device.userCode,
  }
}

/** One completed device authorization: its code and verifier. */
export interface CodexDeviceCode {
  readonly authorizationCode: string
  readonly codeVerifier: string
}

/** The outcome of one device-authorization poll. */
export type DevicePollOutcome =
  | { status: 'complete'; value: CodexDeviceCode }
  | { status: 'pending'; intervalSeconds?: number }
  | { status: 'failed'; message: string }

/** Poll the device authorization once. */
export async function pollDeviceAuthorization(
  device: CodexDeviceAuthorization,
  signal?: AbortSignal,
): Promise<DevicePollOutcome> {
  const response = await fetch(DEVICE_TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      device_auth_id: device.deviceAuthId,
      user_code: device.userCode,
    }),
    ...(signal === undefined ? {} : { signal }),
  })
  if (response.ok) {
    const json = await response.json() as { authorization_code?: unknown; code_verifier?: unknown }
    if (typeof json.authorization_code !== 'string' || typeof json.code_verifier !== 'string') {
      return { status: 'failed', message: `Invalid ChatGPT device authorization token response: ${JSON.stringify(json)}` }
    }
    return {
      status: 'complete',
      value: { authorizationCode: json.authorization_code, codeVerifier: json.code_verifier },
    }
  }
  if (response.status === 403 || response.status === 404) return { status: 'pending' }
  const body = await response.text().catch(() => '')
  let errorCode: unknown
  try {
    const parsed = JSON.parse(body) as { error?: unknown }
    const error = parsed.error
    errorCode = typeof error === 'object' && error !== null
      ? (error as { code?: unknown }).code
      : error
  } catch {
    // A non-JSON failure body carries no actionable error code.
  }
  if (errorCode === 'deviceauth_authorization_pending') return { status: 'pending' }
  if (errorCode === 'slow_down') return { status: 'pending', intervalSeconds: 5 }
  return {
    status: 'failed',
    message: `ChatGPT device authorization failed with status ${String(response.status)}${body.length > 0 ? `: ${body}` : ''}`,
  }
}

/**
 * Run the whole device flow: start it, surface the notice, poll until the
 * human approves, and exchange the code for a grant.
 * @param session - the seam's conversation session.
 * @returns the fresh grant, ready to store.
 */
export async function loginDeviceFlow(session: AuthorizationSession): Promise<CodexOAuthGrant> {
  const device = await startDeviceAuthorization(session.signal)
  session.notify(deviceNotice(device))
  const exchanged = await pollUntilComplete(device, session.signal)
  return exchangeDeviceCode(exchanged, session.signal)
}

/** Poll a device authorization until the human approves, honoring `slow_down` steps. */
async function pollUntilComplete(
  device: CodexDeviceAuthorization,
  signal?: AbortSignal,
): Promise<CodexDeviceCode> {
  const deadline = Date.now() + DEVICE_CODE_TIMEOUT_SECONDS * 1000
  let intervalMs = Math.max(1000, Math.floor(device.intervalSeconds * 1000))
  let slowDowns = 0
  while (Date.now() < deadline) {
    const outcome = await pollDeviceAuthorization(device, signal)
    if (outcome.status === 'complete') return outcome.value
    if (outcome.status === 'failed') throw new Error(outcome.message)
    if (outcome.intervalSeconds !== undefined) {
      slowDowns += 1
      intervalMs = Math.max(intervalMs, Math.floor(outcome.intervalSeconds * 1000))
    }
    const remaining = deadline - Date.now()
    /* v8 ignore next 2 -- the sleep below clamps to `remaining`, so the loop
       condition exits first; only a real-timer poll slower than the remaining
       budget reaches this check */
    if (remaining <= 0) break
    await abortableSleep(Math.min(intervalMs, remaining), signal)
  }
  throw new Error(slowDowns > 0
    ? 'ChatGPT device flow timed out after repeated slow_down responses'
    : 'ChatGPT device flow timed out')
}

/** Exchange a device authorization code for tokens. */
async function exchangeDeviceCode(
  code: CodexDeviceCode,
  signal?: AbortSignal,
): Promise<CodexOAuthGrant> {
  return readTokenPayload(await tokenRequest({
    grant_type: 'authorization_code',
    client_id: CLIENT_ID,
    code: code.authorizationCode,
    code_verifier: code.codeVerifier,
    redirect_uri: DEVICE_REDIRECT_URI,
  }, signal), 'exchange')
}

/**
 * Refresh a grant through the token endpoint.
 * @param refreshToken - the stored refresh token.
 * @param signal - cancellation for the network call.
 * @returns the next grant, or undefined when the provider refuses the refresh.
 */
export async function refreshGrant(
  refreshToken: string,
  signal?: AbortSignal,
): Promise<CodexOAuthGrant | undefined> {
  const response = await tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: refreshToken,
    client_id: CLIENT_ID,
  }, signal)
  if (!response.ok) return undefined
  return readTokenPayload(response, 'refresh')
}

/** One form-encoded token request. */
async function tokenRequest(
  params: Record<string, string>,
  signal?: AbortSignal,
): Promise<Response> {
  return fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
    ...(signal === undefined ? {} : { signal }),
  })
}

/** Validate a token response and build the stored grant. */
async function readTokenPayload(
  response: Response,
  operation: 'exchange' | 'refresh',
): Promise<CodexOAuthGrant> {
  if (!response.ok) {
    throw new Error(`ChatGPT token ${operation} failed (${String(response.status)}): ${await responseBody(response)}`)
  }
  const json = await response.json() as {
    access_token?: unknown
    refresh_token?: unknown
    expires_in?: unknown
  }
  if (typeof json.access_token !== 'string' || typeof json.refresh_token !== 'string'
    || typeof json.expires_in !== 'number') {
    throw new Error(`ChatGPT token ${operation} response missing fields: ${JSON.stringify(json)}`)
  }
  const now = Date.now()
  return {
    accessToken: json.access_token,
    refreshToken: json.refresh_token,
    expiresAt: now + json.expires_in * 1000,
    issuedAt: now,
  }
}

/** The body tail of a failed response, for diagnostics. */
async function responseBody(response: Response): Promise<string> {
  const text = await response.text().catch(() => '')
  return text.length > 0 ? `: ${text}` : ` (${response.statusText})`
}

/** Sleep that rejects on abort. */
function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted === true) {
      reject(new Error('ChatGPT login cancelled'))
      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = (): void => {
      clearTimeout(timer)
      reject(new Error('ChatGPT login cancelled'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}
