---
description: "First-party model catalog for the DeepSeek Harness LLM seam: vendored provider and model data with provenance and drift gates."
kind: "package-reference"
---

# @deepseek-ai/dsh-llm-catalog

English | [中文](README.zh.md)

## Summary

`@deepseek-ai/dsh-llm-catalog` owns provider identity and model truth for the harness LLM seam. It vendors per-provider JSON data (provider id, display name, protocols, endpoints, models with context windows, output caps, modalities, reasoning metadata, cost) plus a typed schema, provenance stamps, and drift gates. Every catalog reader — `llm-pi-ai` catalog, discovery, and the configurable-provider directory — consumes this package, and pi-ai's readers are never consulted for identity or model truth (D-V01).

## Table of Contents

- [Use this package](#use-this-package)
- [Understand the implementation](#understand-the-implementation)
- [Known Limitations and Deferred Work](#known-limitations-and-deferred-work)

-----

<a id="use-this-package"></a>
## Use this package

The catalog is a vendored snapshot refreshed by `pnpm --filter @deepseek-ai/dsh-llm-catalog run sync`, never a runtime fetch (D-V02). Each file in `data/*.json` carries `provenance: { source, version, originalId, syncedAt, hash }` and is shipped on the repository's cadence. `scripts/verify-provenance.ts` and `scripts/verify-drift.ts` gate CI.

Provider ids are product names, audited at first sync (D-V03): `opencode` → `opencode-zen`, aggregate `deepseek` → `deepseek-official` (native adapter), `anthropic` split into `anthropic` (API key) and `claude-code` (OAuth), token-plan family renamed. A settings section naming a retired id fails loudly with the replacement named.

Auth is catalog data (D-V04): each provider declares `auth: { apiKeyEnv, oauth, apiKeyLogin }`; directory and adapter auth wiring read that declaration.

### Read the catalog

```ts
import { catalogProvider, catalogProviders, catalogModels, catalogProviderIds, retiredProvider } from '@deepseek-ai/dsh-llm-catalog'

catalogProviderIds() // => ['anthropic', 'claude-code', 'openrouter', 'opencode-zen', ...]
catalogProvider('opencode-zen') // => { id, displayName, protocols, baseUrls, auth }
catalogModels('openrouter') // => Map<modelId, CatalogModel>
retiredProvider('opencode') // => { replacement: 'opencode-zen' }
```

### Sync from upstream

```sh
pnpm --filter @deepseek-ai/dsh-llm-catalog run sync
pnpm --filter @deepseek-ai/dsh-llm-catalog run verify:provenance
pnpm --filter @deepseek-ai/dsh-llm-catalog run verify:drift
```

The sync reads the installed `@earendil-works/pi-ai` data files (MIT-licensed, same source `llm-openai-codex` vendors from) and rewrites `data/*.json` with renames, auth declarations, and provenance.

-----

<a id="understand-the-implementation"></a>
## Understand the implementation

<details>
<summary>Implementation internals — click to expand</summary>

### Design philosophy

Identity and model truth are data, not dependency. Vendored JSON keeps the catalog deterministic between boots; provenance and drift gates make upstream additions fail closed until classified.

### Source map

| File | Role |
|---|---|
| `src/types.ts` | Harness-owned enums and interfaces with drift gates |
| `src/index.ts` | Catalog readers (`catalogProvider`, `catalogModels`, retired ids) |
| `src/invariant.ts` | Runtime invariant registration |
| `data/*.json` | Vendored provider files (one per provider) with provenance |
| `scripts/sync.ts` | Vendoring script (D-V02, D-V03, D-V05) |
| `scripts/verify-*.ts` | CI gates for provenance and drift |

### Drift gates

`Record`-key gates over modalities, thinking levels, thinking formats, maxTokens fields, cache-control formats, and chat-template vars (D-V05) mirror `llm-pi-ai/src/catalog.ts` but pin harness-owned types. `scripts/verify-drift.ts` validates every vendored model against them; an upstream addition fails sync until classified.

### Retired ids

`RETIRED_PROVIDERS` maps every renamed id to its replacement; consumers refuse retired ids loud, never aliased.

</details>

-----

<a id="known-limitations-and-deferred-work"></a>
## Known Limitations and Deferred Work

- No runtime fetch of models.dev or provider `/models` for catalog routes — freshness is sync PRs only.
- Cost metadata is vendored verbatim but never read by harness code.
- The catalog lists what upstream publishes; per-subscription filtering is deferred.

### Dev Note

<details>
<summary>Working context for maintainers — click to expand</summary>

Future tail deletion (D-V10) will remove pi-ai and the webworker stub; engine migration (D-V06–V09) will replace compat vocabulary.

</details>
