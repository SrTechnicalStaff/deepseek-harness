/**
 * The browser half of one authorization attempt: the seam's neutral notices
 * and prompts restated as controller-owned events, with the pending-prompt
 * settlement contracts the `respond` Remote method completes. Nothing in this
 * module knows which provider's flow is running.
 *
 * @module @deepseek-ai/dsh-api-authorization-controller/src/interaction
 */

import { Context } from '@deepseek-ai/cordis'
import { AuthorizationDeclinedError } from '@deepseek-ai/dsh-authorization'
import type {
  AuthorizationInteraction,
  AuthorizationNotice,
  AuthorizationPrompt,
} from '@deepseek-ai/dsh-authorization'
import type { CredentialKey } from '@deepseek-ai/dsh-credentials'
import type { PendingPromptRegistry } from './index.ts'
import type { AuthorizationNoticeEvent, AuthorizationPromptEvent, AuthorizationWirePrompt } from './types.ts'

let promptSequence = 0

/** Mint one process-unique prompt id for the pending-prompt table. */
function nextPromptId(): string {
  return `authorization:${++promptSequence}`
}

/**
 * Project one seam prompt onto the wire, dropping the signal the seam sets on
 * prompts it may withdraw later: the browser cannot act on it, and the host
 * owns the withdrawal through the pending table.
 * @param prompt - the seam prompt.
 * @returns the JSON-safe projection.
 */
function wirePrompt(prompt: AuthorizationPrompt): AuthorizationWirePrompt {
  switch (prompt.kind) {
    case 'select':
      return { kind: 'select', message: prompt.message, options: prompt.options }
    case 'secret':
      return {
        kind: 'secret',
        message: prompt.message,
        ...prompt.placeholder === undefined ? {} : { placeholder: prompt.placeholder },
      }
    default:
      return {
        kind: 'text',
        message: prompt.message,
        ...prompt.placeholder === undefined ? {} : { placeholder: prompt.placeholder },
      }
  }
}

/** One prompt awaiting the browser's answer, with its two settlement paths. */
export class PendingPrompt {
  /** The answer to await; rejects with {@link AuthorizationDeclinedError} when declined. */
  readonly promise: Promise<string>
  /** Settles with the browser's typed text or chosen option id. */
  private settleAnswer!: (value: string) => void
  /** Settles as declined. */
  private settleDecline!: (error: unknown) => void

  constructor() {
    this.promise = new Promise<string>((resolve, reject) => {
      this.settleAnswer = resolve
      this.settleDecline = reject
    })
  }

  /** Settle with the browser's typed text or chosen option id. */
  submit(value: string): void {
    this.settleAnswer(value)
  }

  /**
   * Settle as declined.
   * @param reason - the decline message the flow surfaces.
   */
  withdraw(reason = 'the authorization prompt was declined'): void {
    this.settleDecline(new AuthorizationDeclinedError(reason))
  }
}

/**
 * One attempt's seam-facing interaction, routing to the page that started it.
 * Notices are fire-and-forget events; prompts register a {@link PendingPrompt}
 * the page answers through `authorization.respond`.
 */
export class BrowserInteraction implements AuthorizationInteraction {
  /**
   * @param ctx - host context for the typed emissions.
   * @param prompts - the shared pending-prompt table.
   * @param key - the credential record this attempt writes.
   * @param attemptId - the starting page's opaque attempt id, echoed on events.
   */
  constructor(
    private readonly ctx: Context,
    private readonly prompts: PendingPromptRegistry,
    private readonly key: CredentialKey,
    private readonly attemptId: string,
  ) { }

  /**
   * Forward one notice to every Client; the page that started the attempt
   * renders it, others ignore a notice for an attempt they do not own.
   * @param notice - what is happening, or what the human must do next.
   */
  notify(notice: AuthorizationNotice): void {
    const event: AuthorizationNoticeEvent = { key: this.key, notice, attemptId: this.attemptId }
    this.ctx.emit('authorization/notice', event)
  }

  /**
   * Put a question to the page that started the attempt and wait for the
   * answer routed back through `authorization.respond`.
   * @param prompt - the seam prompt to restate.
   * @returns the answer, or rejects with {@link AuthorizationDeclinedError}
   *   when the page declines or the attempt ends first.
   */
  async prompt(prompt: AuthorizationPrompt): Promise<string> {
    const promptId = nextPromptId()
    const pending = new PendingPrompt()
    this.prompts.register(this.key, promptId, pending)
    const event: AuthorizationPromptEvent = {
      key: this.key,
      attemptId: this.attemptId,
      promptId,
      prompt: wirePrompt(prompt),
    }
    this.ctx.emit('authorization/prompt', event)
    // A flow that races a typed code against a browser callback withdraws the
    // losing prompt here; settle as declined so the flow keeps moving.
    prompt.signal?.addEventListener('abort', () => {
      const stillHere = this.prompts.take(this.key, promptId)
      if (stillHere !== undefined) stillHere.withdraw('the sign-in prompt was withdrawn')
    }, { once: true })
    return pending.promise
  }
}
