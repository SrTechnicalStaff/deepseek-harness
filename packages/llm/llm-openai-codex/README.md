---
description: "Native OpenAI Codex adapter: harness-owned ChatGPT OAuth and chatgpt.com wire client for the `openai-codex` provider route."
kind: "package-reference"
---
# @deepseek-ai/dsh-llm-openai-codex

English | [中文](README.zh.md)

## Summary

`dsh-llm-openai-codex` is the harness-owned OpenAI Codex provider for the `openai-codex` route on `ctx.llm`. It implements the ChatGPT subscription path itself — the device-code OAuth flow against `auth.openai.com`, the Responses-protocol SSE client against `chatgpt.com/backend-api/codex/responses`, and the model catalog — with no third-party provider library in the request path. Sign-in commits an OAuth grant through the harness credential seam, requests authenticate with the stored access token (rotated under the seam's document lock), and the same authorization surface that serves other providers drives the login. When this adapter is mounted, the pi-ai adapter withholds the route so the two never collide.

## Use this package

Mount it in a base-backed composition with an optional `llm-openai-codex:` settings section:

```yaml
- name: '@deepseek-ai/dsh-llm-openai-codex'
```

The route is dormant until a ChatGPT grant is stored: sign in through the Models page provider card (with the sign-in surface installed) or headlessly through the authorization seam. The credentials must include a ChatGPT Plus/Pro subscription — this provider has no API-key path.

### Native pieces

- **OAuth**: device-code flow (`app_EMoamEEZ73f0CkXaXp7hrann`, RFC 8628 polling with `slow_down` backoff), token exchange, and refresh — the grant is stored at `llm-openai-codex/openai-codex`.
- **Wire**: SSE `POST {base}/codex/responses` with the Responses-API message vocabulary, reasoning effort mapping, tool calls, images (base64 `input_image`), and prompt-cache keys from the harness session id.
- **Catalog**: the seven Codex models (gpt-5.3-codex-spark through gpt-5.6-*) vendored from the MIT-licensed upstream catalog.

### Configuration

| Field | Default | Meaning |
|---|---|---|
| `retryPolicy` | normal | Provider-owned retry policy executed by `dsh-llm-retry` |
| `defaultContextWindow` | 272,000 | Context capacity for a model the catalog does not describe |
| `defaultMaxTokens` | 128,000 | Output capability for a model the catalog does not describe |

The generated [configuration catalog](../../../docs/config-catalog.md) is the exhaustive source for every accepted field.

### Coexistence with pi-ai

Both adapters may be mounted: the pi-ai adapter accepts `withheldProviders: [openai-codex]`, which removes the route from its directory, its registered routes, and its sign-in flows. The `dsh-llm-pi-ai-oauth` bundle ships that combination.

## Dev Note

The wire and OAuth shapes were verified against the MIT-licensed `@earendil-works/pi-ai` codex implementation, which this package replaces rather than imports.

## Model Experience

### Model request

#### What the model sees

The adapter assembles requests from the harness message vocabulary and streams raw chunks; the model sees the same conversation as with any other provider, with system prompts in `instructions`.

#### Token effect

Request tokens are the provider's own message sizing; the adapter reports usage tokens from the backend and adds none of its own.

#### KV Cache effect

Each session id maps to a ChatGPT prompt-cache key (≤ 64 characters), so repeated turns within a session reuse provider-side caching automatically.

## Known Limitations and Deferred Work

- SSE transport only, with per-request `previous_response`-less continuation via prompt-cache keys; the websocket transport the codex backend also offers is not implemented.
- Reasoning blocks in history are not replayed (the backend expects encrypted reasoning payloads the harness does not retain).
- Sign-in requires a ChatGPT Plus/Pro subscription; there is no API-key fallback for this route.
- The catalog is maintained by hand from the upstream data; model additions are manual updates.
- An attempt or request in flight keeps the connection facts it started with; a grant revoked server-side fails the next request with `AUTH` until re-signed-in.

