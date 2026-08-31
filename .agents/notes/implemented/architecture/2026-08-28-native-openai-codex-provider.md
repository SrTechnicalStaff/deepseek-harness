# Agent Note: Native OpenAI Codex provider

Status: implemented

English | [中文](2026-08-28-native-openai-codex-provider.zh.md)

## Problem

The Codex (ChatGPT subscription) route was reachable only through the pi-ai library: `dsh-llm-pi-ai` translated the harness request into pi-ai's model, and pi-ai owned the ChatGPT OAuth flow, the `openai-codex-responses` wire client, the model catalog, and the token refresh. Uninstalling `@earendil-works/pi-ai` (or its adapter) removed the provider entirely, even though nothing in the harness's own seams needed pi-ai for it: the authorization seam, the credential store, and the sign-in surface are provider-neutral. The harness needed the provider to be its own, with pi-ai at most an adjacent library for other routes.

## Decision

Ship a native adapter — `@deepseek-ai/dsh-llm-openai-codex` — owning the whole ChatGPT subscription path:

- **OAuth**: the device-code flow (`https://auth.openai.com/api/accounts/deviceauth/usercode` → poll `/token` → exchange + refresh at `/oauth/token`, client id `app_EMoamEEZ73f0CkXaXp7hrann`) implemented by this package and surfaced through the authorization seam, so the existing browser sign-in drives it.
- **Credentialing**: the grant is stored as `llm-openai-codex/openai-codex` in the harness credential store; requests authenticate with the access token, refreshed inside `credentials.modifyRecord` so rotation is atomic under the document lock. The account id required by `chatgpt-account-id` is decoded from the token's JWT claim.
- **Wire**: SSE `POST {base}/codex/responses` with the Responses-API message vocabulary, reasoning-effort mapping, tools, images, prompt-cache keys from the session id, and the codex event vocabulary (`response.done` aliasing `response.completed`), translated directly into harness `StreamChunk` values.
- **Catalog**: the seven Codex models vendored from the MIT-licensed pi-ai data file with attribution.

The protocol shapes were verified against the MIT-licensed pi-ai codex implementation as reference, never as a runtime dependency.

**Coexistence with pi-ai.** The LLM registry permits one adapter (and one configurable-provider declaration) per route, so `dsh-llm-pi-ai` gains a `withheldProviders` config: withheld ids leave its directory, its registered routes, and its sign-in flows. The optional `dsh-llm-pi-ai-oauth` bundle mounts the native adapter, the sign-in stack, and the withhold in one patch, so pi-ai keeps serving every other route while `openai-codex` is harness-owned end to end.

## Alternatives considered

- **Keeping pi-ai as the provider and building only the surface.** That is what the first sign-in round shipped, and it is exactly the coupling being removed: the wire client, OAuth, catalog, and refresh all live in pi-ai's dist, so the provider dies with the library.
- **A generic OpenAI-compatible adapter.** The codex backend is the Responses API with ChatGPT auth; a generic adapter would either re-derive the same code or duplicate the OAuth, and the catalog/compat quirks (grammar tools, prompt-cache keys, encrypted reasoning) stay codex-specific.
- **Registry-level route takeover.** Making the registry itself replace a declared provider would change global registration semantics for one route's migration; the per-adapter withhold keeps the change local and reversible.

## Consequences

- New package `dsh-llm-openai-codex` (adapter, OAuth, wire, catalog, grant store), registered in the host aggregate; the bundle now carries it plus the withhold restate of the pi-ai row.
- The browser sign-in surface gained a second keyed registration for the `llm-openai-codex` settings namespace.
- Sign-in is ChatGPT Plus/Pro only; stored grants move to the native record scope (one-time re-login at cutover). The route id stays `openai-codex`, so settings and saved sessions survive.
- pi-ai remains fully usable for its other catalog routes; `withheldProviders` is opt-in.

## Testing

The adapter suite drives the OAuth flow and the wire translation against scripted fixtures: device-flow start/poll/refresh with mocked endpoints, grant-store rotation and refusal under the credential seam, SSE event translation (text, reasoning, tool calls, terminal statuses, usage accounting), request serialization (instructions, input items, tools, images, cache keys), and the credential gates (`MISSING_CREDENTIAL`/`INVALID_CREDENTIAL`). The pi-ai suite covers the withhold on directory, routes, and flows; the composition spec mounts the plugin and asserts the route, directory entry, and sign-in flow together. Real-API verification is key-gated: the record/replay harness replays keyless fixtures, and a live subscription exercises the device flow against auth.openai.com.