/**
 * Host Remote owner for the authorization seam: the `authorization` namespace a
 * configuration surface (the Models provider cards) reads flows from and drives
 * attempts with. The browser half of each attempt — the interaction the seam
 * hands whoever starts it — is a {@link BrowserInteraction}: notices forward as
 * `authorization/notice` events and prompts travel as `authorization/prompt`
 * events answered through the `respond` method, so the conversation reaches
 * exactly the page that started it while every surface keeps one neutral
 * vocabulary.
 *
 * @module @deepseek-ai/dsh-api-authorization-controller
 */

import { Context } from '@deepseek-ai/cordis'
import type { AuthorizationEntry } from '@deepseek-ai/dsh-authorization/types'
import type { AuthorizationService } from '@deepseek-ai/dsh-authorization'
import { parseCredentialKey } from '@deepseek-ai/dsh-credentials'
import type { CredentialKey, CredentialProvider } from '@deepseek-ai/dsh-credentials'
import { Remote, TypertRemoteFailure, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import { z } from 'zod'
import { BrowserInteraction, PendingPrompt } from './interaction.ts'
import type { AuthorizationFlowView, AuthorizationStatusView } from './types.ts'

const keySchema = z.string().min(1)
const attemptIdSchema = z.string().min(1).max(128)
const promptIdSchema = z.string().min(1).max(128)
const keyRequestSchema = z.object({ key: keySchema })

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Host owner of the `authorization` Remote namespace. */
    authorizationController: AuthorizationController
  }
}

/**
 * Host service backing the generated `ctx.remote.authorization` namespace.
 * Kept registered when the seam is absent so a surface can answer with an
 * actionable missing-seam diagnostic instead of a dead namespace.
 */
export class AuthorizationController extends TypertRemoteService {
  /**
   * Render one registered flow for the wire.
   * @param entry - the seam's public entry.
   * @returns the flow view.
   */
  private static flowView(entry: AuthorizationEntry): AuthorizationFlowView {
    return {
      key: entry.key,
      label: entry.label,
      methods: entry.methods,
      inFlight: entry.inFlight,
    }
  }

  /** Brand one raw key or report a `bad-request` failure. */
  private static parseKey(value: string): CredentialKey {
    const parsed = keySchema.safeParse(value)
    if (!parsed.success) {
      throw new TypertRemoteFailure({
        code: 'bad-request',
        message: 'invalid payload for authorization key',
        details: { issues: parsed.error.issues },
      })
    }
    try {
      return parseCredentialKey(parsed.data)
    } catch (error: unknown) {
      throw new TypertRemoteFailure({
        code: 'bad-request',
        // `parseCredentialKey` rejects only with TypeError, so the fallback text
        // is unreachable but keeps a foreign throw from leaking raw.
        /* v8 ignore next -- parseCredentialKey throws TypeError or nothing */
        message: error instanceof Error ? error.message : `invalid credential key "${parsed.data}"`,
        details: {},
      })
    }
  }

  /** The one registered flow for a key, or the failure naming what is missing. */
  private flow(key: CredentialKey): AuthorizationEntry {
    const entry = this.seam().describe(key)
    if (entry === undefined) {
      throw new TypertRemoteFailure({
        code: 'no-flow',
        message: `no authorization flow handles "${key}"; sign-in is offered only by plugins that register one`,
        details: {},
      })
    }
    return entry
  }

  /** The authorization service, or the failure naming what is missing. */
  private seam(): AuthorizationService {
    const authorization = this.ctx.get('authorization')
    if (authorization === undefined) {
      throw new TypertRemoteFailure({
        code: 'internal',
        message: 'authorization service is absent: this deployment does not mount @deepseek-ai/dsh-authorization in its composition',
        details: {},
      })
    }
    return authorization
  }

  /** The optional credential provider, for record-presence reads and sign-out. */
  private credentials(): CredentialProvider | undefined {
    return this.ctx.get('credentials')
  }

  /** Pending prompts shared by every running interaction, drained on settle. */
  private readonly prompts = new PendingPromptRegistry()

  /**
   * @param ctx - Host context where the authorization seam may be mounted.
   */
  constructor(ctx: Context) {
    super(ctx, 'authorizationController', { namespace: 'authorization' })
    // A settled attempt leaves no prompt awaiting an answer that will never
    // come: the page is done with the attempt, and the flow's pending prompt
    // resolves as a decline so the flow ends instead of hanging.
    ctx.on('authorization/settled', (key: CredentialKey) => {
      this.prompts.drain(key, 'the authorization attempt ended')
    })
  }

  /**
   * Every registered authorization flow, for a surface deciding which provider
   * rows can sign in.
   * @returns the flow views in registration order; empty without the seam.
   */
  @Remote
  list(): AuthorizationFlowView[] {
    return this.ctx.get('authorization')?.list().map(entry => AuthorizationController.flowView(entry)) ?? []
  }

  /**
   * Resolve the flow for one credential record a configuration surface is
   * showing.
   * @param key - the `<scope>/<id>` credential record to ask about.
   * @returns the flow view, or undefined when nothing claims the key.
   * @throws TypertRemoteFailure `bad-request` for a malformed key.
   */
  @Remote
  describe(key: string): AuthorizationFlowView | undefined {
    const branded = AuthorizationController.parseKey(key)
    const entry = this.ctx.get('authorization')?.describe(branded)
    return entry === undefined ? undefined : AuthorizationController.flowView(entry)
  }

  /**
   * One provider route's sign-in state: the registered flow, whether an
   * attempt is running, and whether a credential record is already stored.
   * @param key - the credential record for one provider route.
   * @returns the join; `flow` is absent while no plugin registers one.
   * @throws TypertRemoteFailure `bad-request` for a malformed key.
   */
  @Remote
  async status(key: string): Promise<AuthorizationStatusView> {
    const branded = AuthorizationController.parseKey(key)
    const entry = this.ctx.get('authorization')?.describe(branded)
    const record = await this.credentials()?.describeRecord(branded)
    return {
      ...entry === undefined ? {} : { flow: AuthorizationController.flowView(entry) },
      recordConfigured: record?.configured === true,
    }
  }

  /**
   * Start one authorization attempt and return immediately: the attempt runs
   * asynchronously, forwarding notices and prompts to the starting page and
   * settling through `authorization/settled`. The page that started it mints
   * `attemptId` and filters the forwarded events on it, so another open tab
   * rendering the same provider never joins the conversation.
   * @param key - the credential record to authorize.
   * @param method - one of the flow's method ids; omit to use the most preferred.
   * @param attemptId - opaque page-owned id echoed on every mid-attempt event.
   * @returns the started acknowledgement.
   * @throws TypertRemoteFailure `bad-request`, `no-flow`, `unknown-method`, or
   *   `already-in-flight`.
   */
  @Remote
  begin(key: string, method: string | undefined, attemptId: string): { readonly started: true } {
    const branded = AuthorizationController.parseKey(key)
    const entry = this.flow(branded)
    // The seam types a flow's method list as a non-empty tuple, so the
    // optional forms below cannot produce undefined from a registered flow.
    /* v8 ignore next -- unreachable while the seam's method list is non-empty */
    const resolved = method ?? entry.methods[0]?.id
    /* v8 ignore next 6 -- unreachable while the seam's method list is non-empty */
    if (resolved === undefined) {
      throw new TypertRemoteFailure({
        code: 'unknown-method',
        message: `authorization flow for "${key}" offers no method — its flow declared none`,
        details: {},
      })
    }
    if (!entry.methods.some(candidate => candidate.id === resolved)) {
      throw new TypertRemoteFailure({
        code: 'unknown-method',
        message: `authorization flow for "${key}" offers no method "${resolved}"`,
        details: {},
      })
    }
    const parsedAttempt = attemptIdSchema.safeParse(attemptId)
    if (!parsedAttempt.success) {
      throw new TypertRemoteFailure({
        code: 'bad-request',
        message: 'invalid payload for authorization attempt id',
        details: { issues: parsedAttempt.error.issues },
      })
    }
    if (entry.inFlight) {
      throw new TypertRemoteFailure({
        code: 'already-in-flight',
        message: `an authorization attempt for "${key}" is already running`,
        details: {},
      })
    }
    // The seam releases its key only after the settle dispatch, in which this
    // controller's drain listener clears every pending prompt, so a prompt can
    // never outlive the in-flight gate above.
    /* v8 ignore start -- unreachable defensive arm; the settle dispatch drains before the seam releases the key */
    if (this.prompts.has(branded)) {
      throw new TypertRemoteFailure({
        code: 'already-in-flight',
        message: `an authorization attempt for "${key}" is already running`,
        details: {},
      })
    }
    /* v8 ignore stop */
    // The seam owns one attempt per key; this controller owns only the
    // browser half. Run it detached: the Remote caller already got its
    // acknowledgement, and the terminal lands on `authorization/settled`.
    void this.runAttempt(branded, resolved, parsedAttempt.data)
    return { started: true }
  }

  /**
   * Run one accepted attempt with the browser interaction.
   * @param key - the credential record being authorized.
   * @param method - the chosen method id.
   * @param attemptId - the page's echo id.
   */
  private async runAttempt(key: CredentialKey, method: string, attemptId: string): Promise<void> {
    const interaction = new BrowserInteraction(this.ctx, this.prompts, key, attemptId)
    try {
      await this.seam().begin({ key, method, interaction })
    } catch (error: unknown) {
      // Failures already settle as `authorization/settled` with `failed`; the
      // log keeps the cause chain for a page that may no longer be open.
      this.ctx.logger.warn('authorization: an attempt for "%s" failed: %s', key, String(error))
      this.ctx.logger.warn(error)
    }
  }

  /**
   * Withdraw one running attempt. The attempt settles `cancelled` and its
   * pending prompt resolves as declined so the flow ends.
   * @param key - the credential record whose attempt should stop.
   * @throws TypertRemoteFailure `bad-request` for a malformed key.
   */
  @Remote
  cancel(key: string): void {
    const branded = AuthorizationController.parseKey(key)
    this.ctx.get('authorization')?.cancel(branded)
  }

  /**
   * Submit the browser's answer to a prompt the page is showing. A null answer
   * is a decline: the flow proceeds as though the prompt were declined.
   * @param key - the credential record the attempt is authorizing.
   * @param promptId - the prompt id the page received.
   * @param answer - the typed text or chosen option id, or null to decline.
   * @returns whether the answer reached a live prompt.
   * @throws TypertRemoteFailure `bad-request` for malformed arguments.
   */
  @Remote
  respond(key: string, promptId: string, answer: string | null): { readonly answered: boolean } {
    const parsedKey = keyRequestSchema.safeParse({ key })
    if (!parsedKey.success) {
      throw new TypertRemoteFailure({
        code: 'bad-request',
        message: 'invalid payload for authorization.respond',
        details: { issues: parsedKey.error.issues },
      })
    }
    const parsedPrompt = promptIdSchema.safeParse(promptId)
    if (!parsedPrompt.success) {
      throw new TypertRemoteFailure({
        code: 'bad-request',
        message: 'invalid payload for authorization.respond',
        details: { issues: parsedPrompt.error.issues },
      })
    }
    let branded: CredentialKey
    try {
      branded = parseCredentialKey(parsedKey.data.key)
    } catch (error: unknown) {
      throw new TypertRemoteFailure({
        code: 'bad-request',
        // `parseCredentialKey` rejects only with TypeError, so the fallback text
        // is unreachable but keeps a foreign throw from leaking raw.
        /* v8 ignore next -- parseCredentialKey throws TypeError or nothing */
        message: error instanceof Error ? error.message : 'invalid credential key',
        details: {},
      })
    }
    const pending = this.prompts.take(branded, parsedPrompt.data)
    if (pending === undefined) return { answered: false }
    if (answer === null) pending.withdraw()
    else pending.submit(answer)
    return { answered: true }
  }

  /**
   * Forget a stored credential record locally ('sign out'). The issuer is not
   * told; a provider needing server-side revocation owns that elsewhere.
   * @param key - the credential record to delete.
   * @throws TypertRemoteFailure `bad-request` for a malformed key, or
   *   `internal` when no credential provider is mounted or the delete fails.
   */
  @Remote
  async signOut(key: string): Promise<void> {
    const branded = AuthorizationController.parseKey(key)
    const credentials = this.credentials()
    if (credentials === undefined) {
      throw new TypertRemoteFailure({
        code: 'internal',
        message: 'credentials service is absent: this deployment mounts no credential provider (e.g. @deepseek-ai/dsh-credentials-local) in its composition',
        details: {},
      })
    }
    try {
      await credentials.deleteRecord(branded)
    } catch (error: unknown) {
      throw new TypertRemoteFailure({
        code: 'internal',
        message: error instanceof Error ? error.message : String(error),
        details: { key },
      })
    }
  }

  /**
   * Pending-prompt count for one key, the observable the package invariant
   * companion checks: a settled key never leaves one.
   * @param key - the credential record to ask about.
   * @returns the number of prompts awaiting a browser answer for that key.
   */
  pendingCountFor(key: CredentialKey): number {
    return this.prompts.count(key)
  }
}

/**
 * The pending-prompt table for one controller. Registered per attempt by
 * {@link BrowserInteraction}, answered through the `respond` Remote method,
 * and drained when an attempt settles or a flow withdraws a losing prompt.
 */
export class PendingPromptRegistry {
  private readonly pending = new Map<CredentialKey, Map<string, PendingPrompt>>()

  /**
   * Track one prompt awaiting the browser's answer.
   * @param key - the record the attempt is authorizing.
   * @param promptId - the id the answer will echo.
   * @param prompt - the pending prompt to settle.
   */
  register(key: CredentialKey, promptId: string, prompt: PendingPrompt): void {
    let byId = this.pending.get(key)
    if (byId === undefined) {
      byId = new Map()
      this.pending.set(key, byId)
    }
    byId.set(promptId, prompt)
  }

  /**
   * Claim one prompt's settlement, removing it from the table.
   * @param key - the record the attempt is authorizing.
   * @param promptId - the prompt id to settle.
   * @returns the pending prompt, or undefined when already withdrawn or drained.
   */
  take(key: CredentialKey, promptId: string): PendingPrompt | undefined {
    const byId = this.pending.get(key)
    if (byId === undefined) return undefined
    const prompt = byId.get(promptId)
    if (prompt === undefined) return undefined
    byId.delete(promptId)
    if (byId.size === 0) this.pending.delete(key)
    return prompt
  }

  /**
   * Resolve every pending prompt for one key as declined. Runs when an attempt
   * settles or a browser disconnect leaves no one to answer; the flow's
   * pending `prompt()` promises reject with `AuthorizationDeclinedError`.
   * @param key - the record whose attempt ended.
   * @param reason - the decline message the prompt surfaces.
   */
  drain(key: CredentialKey, reason: string): void {
    const byId = this.pending.get(key)
    if (byId === undefined) return
    this.pending.delete(key)
    for (const prompt of byId.values()) prompt.withdraw(reason)
  }

  /**
   * Whether any prompt is pending for a key.
   * @param key - the record to ask about.
   */
  has(key: CredentialKey): boolean {
    return (this.pending.get(key)?.size ?? 0) > 0
  }

  /**
   * How many prompts are pending for one key.
   * @param key - the record to ask about.
   */
  count(key: CredentialKey): number {
    return this.pending.get(key)?.size ?? 0
  }
}

export default AuthorizationController
