/**
 * ChatGPT account identity extraction from the access-token JWT, mirroring
 * the claim the ChatGPT backend's `chatgpt-account-id` header expects.
 *
 * @module dsh-llm-openai-codex/account
 */

const JWT_CLAIM_PATH = 'https://api.openai.com/auth'

/** The claim values the access token carries. */
interface OpenAiAuthClaim {
  chatgpt_account_id?: unknown
}

/**
 * Extract the ChatGPT account id from a bearer access token.
 * @param accessToken - the OAuth access token.
 * @returns the account id, or undefined when the token carries none.
 */
export function accountIdOf(accessToken: string): string | undefined {
  const parts = accessToken.split('.')
  if (parts.length !== 3) return undefined
  // Both guards below are proven reachable only in principle: a three-part
  // token always has a second segment, and the decode never fails for
  // base64url text.
  /* v8 ignore start -- second-segment fallback and decode failure are unreachable */
  const payload = decodeBase64Url(parts[1] ?? '')
  if (payload === undefined) return undefined
  /* v8 ignore stop */
  try {
    const parsed = JSON.parse(payload) as { [JWT_CLAIM_PATH]?: OpenAiAuthClaim }
    const accountId = parsed[JWT_CLAIM_PATH]?.chatgpt_account_id
    return typeof accountId === 'string' && accountId.length > 0 ? accountId : undefined
  } catch {
    return undefined
  }
}

/** Decode one base64url JWT segment to UTF-8 text. */
function decodeBase64Url(segment: string): string | undefined {
  const padded = segment.replace(/-/g, '+').replace(/_/g, '/')
    .padEnd(Math.ceil(segment.length / 4) * 4, '=')
  try {
    const bytes = Buffer.from(padded, 'base64')
    return bytes.toString('utf8')
  } catch {
    /* v8 ignore next 1 -- Buffer base64 decoding never throws on base64url text */
    return undefined
  }
}
