---
description: "Optional dsh profile bundle: the native OpenAI Codex adapter, the authorization seam, and the Models-page sign-in surface — with the codex route withheld from pi-ai."
kind: "package-reference"
---
# @deepseek-ai/dsh-llm-pi-ai-oauth

English | [中文](README.zh.md)

## Summary

`dsh-llm-pi-ai-oauth` is the optional profile bundle for Codex (subscription) in this harness. It mounts the harness-owned OpenAI Codex adapter (`@deepseek-ai/dsh-llm-openai-codex`), the authorization seam (`@deepseek-ai/dsh-authorization`), its Remote controller (`@deepseek-ai/dsh-api-authorization-controller`), and the Models-page sign-in control (`@deepseek-ai/dsh-client-ui-provider-oauth`), and it withholds `openai-codex` from the pi-ai adapter so the two never compete for the route. The base `web` profile stays untouched without it.

## Use this package

Install the bundle into a base-backed profile, then restart it:

```sh
dsh plugin --profile <name> add @deepseek-ai/dsh-llm-pi-ai-oauth
dsh --profile <name>
```

After the restart, **Settings → Models → Add provider → OpenAI Codex** presents the provider; its card offers **Sign in**, which runs the ChatGPT device-code login (open the verification page, enter the code, approve). The stored grant authenticates the route for as long as ChatGPT refreshes it — no pi-ai dependency anywhere in the request path, so the Codex provider keeps working even if pi-ai is removed from the installation.

Removing the package withdraws the rows and the withhold on the next profile start:

```sh
dsh plugin --profile <name> remove @deepseek-ai/dsh-llm-pi-ai-oauth
```

## Dev Note

None.

## Model Experience

None, as a composition patch layer registers nothing model-facing; the mounted rows own any effect.

#### KV Cache effect

No direct effect.

## Known Limitations and Deferred Work

- The bundle only adds the route and surface for Codex; other pi-ai providers stay with pi-ai until they gain native adapters of their own.
- Deployments that mount pi-ai must not configure `openai-codex` under `llm-pi-ai.providers` while the withhold is active — the route belongs to the native adapter.
- Sign-in is browser-only; headless and ACP profiles gain nothing from this bundle.

