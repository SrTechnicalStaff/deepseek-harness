---
description: "Provider-card sign-in surface: starts authorization attempts and renders their notices and prompts on the Models page."
kind: "package-reference"
---
# @deepseek-ai/dsh-client-ui-provider-oauth

English | [中文](README.zh.md)

## Summary

`dsh-client-ui-provider-oauth` puts the sign-in control on the Models page provider cards. It registers one occupant of the `settings.models.provider-card` slot keyed by the `llm-pi-ai` settings namespace, so every pi-ai card — a shipped catalog route, an adopted directory row, or a hand-declared route — shows the control, while a route no authorization flow registers renders nothing. The card starts the attempt, renders the flow's notices and prompts (an open-this-page link and code, a typed or secret answer, an account picker), forwards the answer or a decline, withdraws the attempt, and reports stored-credential state so a signed-in provider shows `Signed in` with a sign-out button.

## Use this package

Mount it in a browser composition that also provides the `authorization` Remote namespace (the `@deepseek-ai/dsh-llm-pi-ai-oauth` profile bundle assembles exactly this). It has no configuration fields.

### What you get

- A **Sign in** button (or a method picker when the flow offers several) on every pi-ai provider card that has a registered authorization flow.
- An in-flight panel showing progress, the notices of this tab's own attempt, and the current prompt, with **Send**, **Dismiss**, and **Cancel**.
- A **Signed in** chip plus **Sign out** once a credential record is stored.
- Inline failure text when a wire call fails (a busy key, a refused sign-out, a malformed prompt).

### How it stays honest

Only this tab's own attempt renders: the card mints one `attemptId` per `begin`, and forwarded notices and prompts whose id does not match are ignored. Settlements clear the attempt and refetch the card's stored-record state. Sign-out deletes the record locally without telling the issuer.

## Dev Note

None.

## Model Experience

None, as the provider-card control renders only the authorization conversation; the flow's prompts originate from the provider plugin.

#### KV Cache effect

No direct effect; the conversation is browser and Host state.

## Known Limitations and Deferred Work

- One card per route at a time: a second attempt for a busy key surfaces the wire failure instead of joining the flow.
- An attempt is process-local: reloading the page mid-login abandons it; the Host resolves the pending prompt as a decline when the attempt settles.
- The card renders only the latest prompt; a flow queueing several prompts shows them one at a time as each is answered.
- Sign-out forgets the record locally without server-side revocation.

