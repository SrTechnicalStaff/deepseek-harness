# Agent Note: Provider sign-in surface

Status: implemented

English | [中文](2026-08-27-provider-sign-in-surface.zh.md)

## Problem

The authorization seam ([credential records and authorization flows](2026-08-13-credential-records-and-authorization-flows.md)) ships the flows for every installed pi-ai provider — `openai-codex` offers only the ChatGPT subscription login — but nothing in the shipped compositions renders one. The seam's interaction must reach "exactly the page that asked", which the [Models-page extension slots](2026-08-26-models-page-extension-slots.md) decision left to a first consumer by staying out of the product. Users configuring Codex (subscription) or GitHub Copilot had to reach the flows in-process.

## Decision

Ship the surface as an **optional in-repo profile bundle** — `@deepseek-ai/dsh-llm-pi-ai-oauth` — that inserts three rows and nothing else: the authorization seam, a new Remote controller, and a client plugin occupying the `settings.models.provider-card` slot keyed by `llm-pi-ai`. The base web profile keeps the terms-of-service-sensitive sign-in out of the default composition, exactly as the slots note intended; the bundle makes the surface one `dsh plugin --profile <name> add` away.

**The wire contract is three forwarded events plus one Remote method pair.** A page mints an `attemptId` and calls `authorization.begin(key, method, attemptId)`, which returns immediately; the attempt runs detached. Notices travel as `authorization/notice` events and prompts as `authorization/prompt` events, both echoing the attempt id so only the starting page renders them, while the seam's own `authorization/settled` stays broadcast — a second tab learns the attempt is over. The page answers through `authorization.respond(key, promptId, answer | null)` (null declines). `authorization/cancel` withdraws, `authorization/status` joins flow, stored-record presence, and in-flight state, and `authorization/signOut` deletes the record locally.

**The controller owns the pending-prompt table.** `dsh-api-authorization-controller` registers the `authorization` namespace over the seam, provides each attempt's interaction, and holds one pending prompt per key until `respond` settles it or the attempt settles — the settle dispatch drains the table synchronously, which is the relation its invariant companion pins and the reason a prompt can never outlive its key. The seam releases the key only after that dispatch, so the controller's in-flight gate (`entry.inFlight`) subsumes the registry half; the registry check stays as a defensive arm only.

**The interaction stays with the seam, not the browser.** The controller restates the seam's neutral notices and prompts as JSON events; `AuthorizationPrompt.signal` never crosses, because the host owns the withdrawal. `respond` reaches exactly the live prompt; a stale answer is a no-op.

## Alternatives considered

- **Forwarding `authorization/prompt` as a waterfall like `approval/request`.** Rejected: the carrier's forwarded waterfalls are Agent-scoped, and an authorization prompt has no agent — it belongs to the page that started it.
- **Streaming the attempt over one Remote call.** The pull/push event contract reuses the existing forwarded-event machinery and its per-Client stream queues without a new stream kind.
- **Reusing `user-questions` for prompts.** Rejected by the original seam decision: that seam validates an agent caller and has one ambient UI provider; an authorization prompt has no agent and must reach the configuration page.
- **Keying the client occupant by route id instead of namespace.** The keyed cell dispatches by settings namespace; the pi-ai family owns one key, and a route without a flow renders nothing.

## Consequences

- New packages: `dsh-api-authorization-controller` (Host Remote namespace, tied to the Typert-generated `/remote` contribution), `dsh-client-ui-provider-oauth` (the provider-card occupant), and `dsh-llm-pi-ai-oauth` (the bundle). `dsh-api-remotes` selects the namespace and forwards the two mid-attempt events; `dsh-authorization` gains client-safe typed event declarations for `authorization/notice` and `authorization/prompt`.
- Default compositions change nothing: the three rows exist only in the optional bundle, so assembled-output snapshots and goldens are untouched.
- The slots note's first consumer is now in-repo: the occupant registers `settings.models.provider-card` keyed `llm-pi-ai` and is removed automatically when the seat's declaring section unmounts.
- One attempt per key with one visible prompt at a time; sign-out deletes the record without server-side revocation; an attempt stays process-local (page reload abandons it, and the Host resolves the pending prompt as a decline).

## Testing

Host specs drive the controller through the real seam and a committing flow: notice and prompt events echo the attempt id, `respond` answers or declines, cancel and settle drain the pending table, malformed keys and busy keys fail with stable codes, and the fail-fast validation rejects before any attempt spawns. Registry and prompt unit tests pin the two settlement paths. A bundle install gate and the full GUI suite cover the composition: `test:gui` plus `test:web` replayed keeps the models page green without and with the occupied slot. Client component specs render the control over a scripted wire: dormant, signing-in, prompt, failure, and signed-in states, including the method picker.