---
description: "First-party LLM transport engine for the DeepSeek Harness: raw fetch and SSE over three protocols."
kind: "package-reference"
---

# @deepseek-ai/dsh-llm-engine

English | [中文](README.zh.md)

## Summary

`@deepseek-ai/dsh-llm-engine` is the first-party transport engine that replaces pi-ai's wire layer with raw `fetch` and SSE over exactly three protocols — `openai-completions`, `openai-responses`, and `anthropic-messages` (D-V06). It carries no Node-only dependency, so the WebWorker row can serve provider routes (D-V12). The `PiAiCompatProfile` switch vocabulary moves verbatim into engine-owned `EngineCompatProfile` types with wire-identical behavior, pinned by mock-server wire suites (D-V07).

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

The engine is not mounted directly; provider adapters (S05 cohort 1: `openrouter`, `opencode-zen`, `opencode-go`, `anthropic`, `claude-code`) are migrated onto it progressively, with both engines mounted until the tail is empty (D-V09). When the tail drains, pi-ai, `llm-pi-ai`, and the worker stub leave the tree and the Node floor returns to 22.18 (D-V10).

```ts
import { streamEngine } from '@deepseek-ai/dsh-llm-engine'

for await (const event of streamEngine(route, request, signal)) {
  // translate to harness StreamChunk
}
```

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

### Design philosophy

Raw fetch + SSE over three protocols, no SDKs. Shared framing is sized by the two in-repo references (`llm-deepseek` and `llm-openai-codex`) plus shared SSE parsing. No per-protocol SDKs, no Node-only transport.

### Source map

| File | Role |
|---|---|
| `src/types.ts` | Engine-owned compat types (D-V07) |
| `src/sse.ts` | Shared SSE framing |
| `src/engine.ts` | Fetch + SSE for three protocols (D-V06, D-V12) |
| `src/invariant.ts` | Runtime invariant companion |

### Wire suites

Mock-server suites moved from `llm-pi-ai/tests/mock-server.ts` pin wire-identical behavior for each protocol and compat switch.

</details>

-----

<a id="known-limitations-and-deferred-work"></a>
## Known Limitations and Deferred Work

- Native transports beyond the three protocols (Bedrock, Vertex, Azure, native Gemini) are served through OpenAI-compatible endpoints where offered, or not at all.
- `claude-code` OAuth is via `anthropic-messages` with bearer to `https://api.anthropic.com`, not `claude -p --bare`.

### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

S04 auth registry (api-key, bearer, OAuth for Copilot + claude-code) and S05 cohort migration (dual-engine mount, worker serving, replay versioning) are tracked in the charter. Tail deletion (S06) removes `llm-pi-ai`, `pi-ai`, the stub, and reverts the Node floor.

</details>
