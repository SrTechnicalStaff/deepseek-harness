---
description: "Host Remote owner for the authorization seam: flow listings, attempt begin/cancel, and the browser sign-in conversation."
kind: "package-reference"
---
# @deepseek-ai/dsh-api-authorization-controller

English | [中文](README.zh.md)

## Summary

`dsh-api-authorization-controller` exposes the authorization seam to the browser as the generated `authorization` Remote namespace. A configuration surface lists and describes the registered flows, starts one attempt per credential key, answers its prompts, withdraws it, and signs a stored credential out. The browser half of a running attempt travels as forwarded events: notices as `authorization/notice`, prompts as `authorization/prompt`, and the terminal as the seam's own `authorization/settled`. The controller owns the pending-prompt table — one prompt awaits exactly one page's answer, and a settled attempt leaves no prompt behind.

## Use this package

Mount it in a composition that also mounts the authorization seam (`@deepseek-ai/dsh-authorization`) so a browser surface can drive sign-in:

```yaml
- name: '@deepseek-ai/dsh-authorization'
- name: '@deepseek-ai/dsh-api-authorization-controller'
```

The namespace stays registered when the seam is absent and answers with an actionable configuration error. It has no configuration fields.

### The Remote methods

| Method | Meaning |
|---|---|
| `list()` | Every registered flow, for a surface deciding which provider rows can sign in |
| `describe(key)` | The flow for one `<scope>/<id>` credential record, if any |
| `status(key)` | One route's join: the flow, stored-record presence, and in-flight state |
| `begin(key, method, attemptId)` | Start one attempt and return immediately; the terminal lands on `authorization/settled` |
| `cancel(key)` | Withdraw the running attempt |
| `respond(key, promptId, answer)` | Submit the page's answer, or `null` to decline |
| `signOut(key)` | Delete the stored credential record locally |

### How the conversation travels

`begin` accepts a page-minted `attemptId`. Every mid-attempt event echoes it, so the page that started the attempt renders it alone, while `authorization/settled` stays broadcast — a second tab learns the attempt is over. `respond` reaches exactly the live prompt for that key; a stale answer (prompt already answered, withdrawn, or drained) is a no-op.

### Failures and recovery

Stable `TypertRemoteFailure` codes: `bad-request`, `no-flow`, `unknown-method`, `already-in-flight`, and `internal`. A settled attempt's pending prompts resolve as declines so the flow ends. The package invariant companion pins that a settled key leaves an empty pending-prompt table.

## Dev Note

None.

## Model Experience

None, as the Remote controller only wires browser sign-in to the authorization seam; the flows own the human-visible text.

#### KV Cache effect

No direct effect; sign-in is Host and browser state.

## Known Limitations and Deferred Work

- One attempt per key at a time, enforced by the seam; a second `begin` for a busy key fails with `already-in-flight`.
- Secrets travel one way: a prompt answer crosses to the Host in `respond`, and no read path returns one.
- An attempt is process-local: reloading the page mid-login abandons it, and the pending prompt resolves as a decline when the attempt settles.
- Sign-out deletes the record locally without telling the issuer; server-side revocation is not declared.

